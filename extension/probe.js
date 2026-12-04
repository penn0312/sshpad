// Runs in the Luna page's MAIN world. Registered by worker.js with world:'MAIN'.
//
// Its only job: answer "which KoKo terminal is the user looking at, and is it
// still connected?" and broadcast the answer to the bar. It never sends input.
// Command delivery always goes back through the worker, which re-samples and
// compares the target token, so nothing here is trusted for execution.
//
// The isolated-world bar cannot read KoKo's Pinia store (separate JS realm),
// which is why this has to live in the page's own world.
(() => {
  if (window.__lunaQuickSample) return;

  const MESSAGE = 'sshpad/state';
  const REQUEST = 'sshpad/sample';
  const RECORD_START = 'sshpad/record-start';
  const RECORD_STOP = 'sshpad/record-stop';
  const RECORD_DUMP = 'sshpad/record-dump';
  const RECORD_QUERY = 'sshpad/record-query';
  const RECORD_STATE = 'sshpad/record-state';
  const RECORD_DONE = 'sshpad/record-done';
  const RECORD_ERROR = 'sshpad/record-error';
  const RECORD_DUMP_RESULT = 'sshpad/record-dump-result';
  const MAX_RECORDING_BYTES = 50 * 1024 * 1024;
  const KOKO_PATH = /\/koko\/connect\/?$/;
  const LUNA_PATH = /(^|\/)luna(?:\/|$)/;
  // Every upstream selector lives here and nowhere else. When JumpServer
  // changes its DOM, this table is the only thing that needs editing.
  const SELECTORS = {
    host: '[data-sshpad]',
    pane: '.sub-view',
    batchInput: '.batch-input',
    activeTab: '.tabs li.active, .tabs .active',
  };
  const TICK = 1000;

  const fail = reason => ({ ok: false, reason, target: null, textLimit: 0 });
  const textEncoder = new TextEncoder();

  function post(payload) {
    try {
      window.postMessage(payload, location.origin);
    } catch { /* never let a hostile page break the probe */ }
  }

  function activeTabLabel(connection) {
    const active = document.querySelector(SELECTORS.activeTab);
    const label = active?.textContent?.replace(/\s+/g, ' ').trim();
    return label || String(connection?.terminalId || 'terminal');
  }

  function rendered(element) {
    if (!element) return false;
    if (typeof element.checkVisibility === 'function') {
      return element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    }
    return element.offsetParent !== null;
  }

  function kokoFrames() {
    const frames = [];
    for (const frame of document.querySelectorAll('iframe')) {
      let url;
      try { url = new URL(frame.src); } catch { continue; }
      if (url.origin !== location.origin || !KOKO_PATH.test(url.pathname)) continue;
      if (!rendered(frame)) continue;
      frames.push(frame);
    }
    return frames;
  }

  function piniaState(frameWindow) {
    try {
      const app = frameWindow.document.querySelector('#app');
      return app?.__vue_app__?.config?.globalProperties?.$pinia?.state?.value ?? null;
    } catch {
      return null;
    }
  }

  // Known path first. The bounded structural scan is the fallback that keeps
  // the extension alive if upstream renames or reshapes the store.
  function findConnection(state) {
    if (!state || typeof state !== 'object') return null;
    const direct = state.connection;
    if (direct && typeof direct.sessionId === 'string' && 'terminalId' in direct) return direct;
    const seen = new Set();
    const queue = [[state, 0]];
    while (queue.length) {
      const [node, depth] = queue.shift();
      if (!node || typeof node !== 'object' || seen.has(node) || seen.size > 200) continue;
      seen.add(node);
      let keys;
      try { keys = Object.keys(node); } catch { continue; }
      if (keys.includes('sessionId') && keys.includes('terminalId') && keys.includes('socket')) return node;
      if (depth >= 4) continue;
      for (const key of keys) {
        try {
          const value = node[key];
          if (value && typeof value === 'object' && !seen.has(value)) queue.push([value, depth + 1]);
        } catch { /* a reactive proxy getter can throw */ }
      }
    }
    return null;
  }

  function frameToken(frame) {
    if (!frame.id) frame.dataset.lqFrame ||= Math.random().toString(36).slice(2, 10);
    return frame.id || frame.dataset.lqFrame;
  }

  function inspectCurrent() {
    if (!LUNA_PATH.test(location.pathname)) return { state: fail('当前页面不是 Luna 终端。') };
    // Inactive tabs keep their panes mounted, so only rendered ones count.
    const panes = [...document.querySelectorAll(SELECTORS.pane)].filter(rendered);
    if (panes.length > 1) return { state: fail('当前标签有分屏。') };
    const frames = kokoFrames();
    if (!frames.length) return { state: fail('当前标签没有已连接的 SSH 终端。') };
    if (frames.length > 1) return { state: fail('当前标签的终端目标不明确。') };
    if (!document.querySelector(SELECTORS.batchInput)) return { state: fail('Luna 未启用当前标签的 SSH 命令发送。') };

    const frame = frames[0];
    let frameWindow;
    try { frameWindow = frame.contentWindow; } catch { return { state: fail('无法读取 KoKo 终端。') }; }
    if (!frameWindow) return { state: fail('KoKo SSH 终端尚未就绪。') };

    const state = piniaState(frameWindow);
    if (!state) return { state: fail('无法读取 KoKo 会话状态。') };

    const connection = findConnection(state);
    if (!connection?.sessionId || !connection.terminalId || !connection.terminal) {
      return { state: fail('当前 SSH 终端未连接或已断开。') };
    }
    if (!connection.socket || connection.socket.readyState !== 1) {
      return { state: fail('当前 SSH 终端未连接或已断开。') };
    }
    if (state.terminal?.currentTab) return { state: fail('当前 KoKo 会话目标不明确。') };
    const paste = state.clipboard?.defaultAccess?.paste;
    if (paste?.enabled !== true || !Number.isSafeInteger(paste.textLimit) || paste.textLimit < 0) {
      return { state: fail('KoKo 会话未允许粘贴命令。') };
    }

    bindSocket(connection);
    return {
      frame,
      connection,
      state: {
        ok: true,
        reason: '',
        target: JSON.stringify([frameToken(frame), connection.sessionId, connection.terminalId]),
        textLimit: paste.textLimit,
        label: activeTabLabel(connection),
      },
    };
  }

  function sample() {
    return inspectCurrent().state;
  }

  // ---- Terminal recording & buffer snapshot --------------------------------
  let rec = null;

  function decodeChunk(chunk, decoder, stream = true) {
    if (typeof chunk === 'string') return chunk;
    if (chunk instanceof ArrayBuffer || ArrayBuffer.isView(chunk)) {
      return decoder.decode(chunk, { stream });
    }
    return '';
  }

  function recordText(text, source) {
    if (!rec || !text) return;
    if (source === 'terminal') rec.source = 'terminal';
    const byteLen = textEncoder.encode(text).byteLength;
    const remaining = MAX_RECORDING_BYTES - rec.bytes;
    if (remaining <= 0) {
      rec.truncated = true;
      stopRecording('limit');
      return;
    }
    if (byteLen > remaining) {
      // Slice conservatively by UTF-8 byte budget without breaking surrogate pairs.
      let acc = '';
      let used = 0;
      for (const ch of text) {
        const len = textEncoder.encode(ch).byteLength;
        if (used + len > remaining) break;
        acc += ch;
        used += len;
      }
      if (acc) {
        rec.chunks.push(acc);
        rec.bytes += used;
      }
      rec.truncated = true;
      stopRecording('limit');
      return;
    }
    rec.chunks.push(text);
    rec.bytes += byteLen;
  }

  function emitRecordState() {
    if (!rec) return;
    post({
      tag: RECORD_STATE,
      active: true,
      id: rec.id,
      label: rec.label,
      startedAt: rec.startedAt,
      bytes: rec.bytes,
    });
  }

  function startRecording(expectedTarget) {
    if (rec) {
      post({ tag: RECORD_ERROR, reason: '当前已有正在进行的录制。' });
      return;
    }
    const inspected = inspectCurrent();
    if (!inspected.state.ok) {
      post({ tag: RECORD_ERROR, reason: inspected.state.reason });
      return;
    }
    if (expectedTarget && inspected.state.target !== expectedTarget) {
      post({ tag: RECORD_ERROR, reason: '当前 SSH 终端已切换，请重试。' });
      return;
    }
    const { connection, state } = inspected;
    const terminal = connection.terminal;
    const socket = connection.socket;
    const id = Math.random().toString(36).slice(2, 10);
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const entry = {
      id,
      target: state.target,
      label: state.label,
      connection,
      terminal,
      socket,
      startedAt: Date.now(),
      bytes: 0,
      truncated: false,
      source: null,
      chunks: [],
      decoder,
      origWrite: null,
      wrappedWrite: null,
      onSocketMessage: null,
      onSocketClose: null,
      statsTimer: 0,
      stopping: false,
    };

    if (typeof terminal?.write === 'function') {
      const origWrite = terminal.write;
      const wrapped = function (...args) {
        try {
          if (rec === entry) {
            const text = decodeChunk(args[0], entry.decoder, true);
            if (text) recordText(text, 'terminal');
          }
        } catch { /* never interfere with terminal rendering */ }
        return origWrite.apply(this, args);
      };
      entry.origWrite = origWrite;
      entry.wrappedWrite = wrapped;
      terminal.write = wrapped;
    }

    if (socket && typeof socket.addEventListener === 'function') {
      const onMessage = event => {
        if (rec !== entry || entry.source === 'terminal') return;
        const raw = event?.data;
        if (typeof raw === 'string') {
          try {
            const msg = JSON.parse(raw);
            if (msg && (msg.type === 'TERMINAL_DATA' || msg.type === 'DATA') && typeof msg.data === 'string') {
              if (!msg.id || msg.id === connection.terminalId) recordText(msg.data, 'socket');
            }
          } catch { /* ignore non-JSON frames */ }
        } else if (raw instanceof ArrayBuffer || ArrayBuffer.isView(raw)) {
          const text = entry.decoder.decode(raw, { stream: true });
          if (text) recordText(text, 'socket');
        } else if (raw && typeof raw.arrayBuffer === 'function') {
          raw.arrayBuffer().then(buf => {
            if (rec !== entry || entry.source === 'terminal') return;
            const text = entry.decoder.decode(buf, { stream: true });
            if (text) recordText(text, 'socket');
          }).catch(() => {});
        }
      };
      const onClose = () => {
        if (rec === entry) stopRecording('disconnected');
      };
      entry.onSocketMessage = onMessage;
      entry.onSocketClose = onClose;
      socket.addEventListener('message', onMessage);
      socket.addEventListener('close', onClose);
    }

    entry.statsTimer = setInterval(() => {
      if (rec !== entry) return;
      if (!entry.connection.socket || entry.connection.socket.readyState !== 1) {
        stopRecording('disconnected');
        return;
      }
      emitRecordState();
    }, 500);

    rec = entry;
    emitRecordState();
  }

  function stopRecording(reason = 'user') {
    const entry = rec;
    if (!entry || entry.stopping) return;
    entry.stopping = true;
    rec = null;

    if (entry.statsTimer) clearInterval(entry.statsTimer);
    if (entry.terminal && entry.wrappedWrite && entry.terminal.write === entry.wrappedWrite) {
      entry.terminal.write = entry.origWrite;
    }
    if (entry.socket && typeof entry.socket.removeEventListener === 'function') {
      if (entry.onSocketMessage) entry.socket.removeEventListener('message', entry.onSocketMessage);
      if (entry.onSocketClose) entry.socket.removeEventListener('close', entry.onSocketClose);
    }

    try {
      const tail = entry.decoder.decode();
      if (tail && !entry.truncated) {
        const tailBytes = textEncoder.encode(tail).byteLength;
        if (entry.bytes + tailBytes <= MAX_RECORDING_BYTES) {
          entry.chunks.push(tail);
          entry.bytes += tailBytes;
        }
      }
    } catch { /* ignore decoder flush errors */ }

    post({
      tag: RECORD_STATE,
      active: false,
      id: entry.id,
      label: entry.label,
      startedAt: entry.startedAt,
      bytes: entry.bytes,
    });
    post({
      tag: RECORD_DONE,
      id: entry.id,
      label: entry.label,
      startedAt: entry.startedAt,
      endedAt: Date.now(),
      bytes: entry.bytes,
      truncated: entry.truncated,
      reason,
      rawText: entry.chunks.join(''),
    });
  }

  function dumpBuffer(expectedTarget) {
    const inspected = inspectCurrent();
    if (!inspected.state.ok) {
      post({ tag: RECORD_DUMP_RESULT, ok: false, reason: inspected.state.reason });
      return;
    }
    if (expectedTarget && inspected.state.target !== expectedTarget) {
      post({ tag: RECORD_DUMP_RESULT, ok: false, reason: '当前 SSH 终端已切换，请重试。' });
      return;
    }
    const buf = inspected.connection.terminal?.buffer?.active;
    if (!buf || typeof buf.getLine !== 'function' || !Number.isFinite(buf.length)) {
      post({ tag: RECORD_DUMP_RESULT, ok: false, reason: '当前终端不支持读取历史缓冲。' });
      return;
    }
    const lines = [];
    for (let i = 0; i < buf.length; i++) {
      const line = buf.getLine(i);
      if (!line) continue;
      const text = typeof line.translateToString === 'function' ? line.translateToString(true) : '';
      if (line.isWrapped && lines.length > 0) {
        lines[lines.length - 1] += text;
      } else {
        lines.push(text);
      }
    }
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    post({
      tag: RECORD_DUMP_RESULT,
      ok: true,
      label: inspected.state.label,
      text: lines.join('\n') + (lines.length ? '\n' : ''),
    });
  }

  // The socket can close without Luna or the DOM changing at all, so its own
  // events are the only trustworthy close signal.
  let boundSocket = null;
  function bindSocket(connection) {
    const socket = connection?.socket;
    if (!socket || socket === boundSocket || typeof socket.addEventListener !== 'function') return;
    boundSocket = socket;
    for (const type of ['open', 'close', 'error']) socket.addEventListener(type, schedule);
  }

  let timer = 0;
  let last = '';
  function publish(state) {
    const key = JSON.stringify(state);
    if (key === last) return;
    last = key;
    try {
      window.postMessage({ tag: MESSAGE, state }, location.origin);
    } catch { /* never let a hostile page break the probe */ }
  }

  function run() {
    if (rec && (!rec.connection.socket || rec.connection.socket.readyState !== 1)) {
      stopRecording('disconnected');
    }
    try {
      publish(sample());
    } catch {
      publish(fail('无法核实 Luna 或 KoKo 的当前会话。'));
    }
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; run(); }, 80);
  }

  // Only structural changes matter; the terminal itself renders inside an
  // iframe and stays out of this observer.
  const observer = new MutationObserver(records => {
    for (const record of records) {
      const node = record.target instanceof Element ? record.target : record.target.parentElement;
      // Our own host re-renders on every state change; observing it would loop.
      if (node?.closest?.(SELECTORS.host)) continue;
      schedule();
      return;
    }
  });

  function start() {
    observer.observe(document.documentElement, {
      childList: true, subtree: true,
      attributes: true, attributeFilter: ['class', 'hidden', 'style', 'src'],
    });
    for (const type of ['focusin', 'pointerdown', 'pageshow']) {
      addEventListener(type, schedule, { capture: true, passive: true });
    }
    addEventListener('popstate', schedule);
    addEventListener('hashchange', schedule);
    addEventListener('online', schedule);
    addEventListener('offline', schedule);
    document.addEventListener('visibilitychange', schedule);
    // Structural properties such as readyState change without any event, so a
    // cheap in-page tick backs the observer up. It costs no IPC and does not
    // wake the service worker.
    setInterval(() => { if (!document.hidden) run(); }, TICK);
    run();
  }

  addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const tag = event.data?.tag;
    if (tag === REQUEST) { run(); return; }
    if (tag === RECORD_START) { startRecording(event.data?.target ?? null); return; }
    if (tag === RECORD_STOP) { stopRecording('user'); return; }
    if (tag === RECORD_DUMP) { dumpBuffer(event.data?.target ?? null); return; }
    if (tag === RECORD_QUERY) { emitRecordState(); }
  });

  // Called by lunaOperation before every delivery so the token it compares is
  // the same one the bar displayed.
  window.__lunaQuickSample = sample;
  window.__lunaQuickProbeReady = true;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();