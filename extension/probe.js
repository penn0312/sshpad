// Runs in the Luna page's MAIN world. Registered by worker.js with world:'MAIN'.
//
// Responsibilities:
// 1. Answer "which KoKo terminal is the user looking at, and is it still connected?"
// 2. Capture live terminal output / scrollback snapshots when requested by the bar.
// 3. Fetch permitted Quick Connect assets, invoke Luna's AssetTree, and bridge Alt+K.
// It never sends terminal command input directly; command delivery goes through the
// worker, which re-samples and verifies the target token.
//
// The isolated-world bar cannot read KoKo's Pinia store (separate JS realm),
// which is why this has to live in the page's own world.
(() => {
  if (typeof window.__lunaQuickProbeTeardown === 'function') {
    try { window.__lunaQuickProbeTeardown(); } catch { /* ignore stale probe */ }
  }

  const life = new AbortController();
  let stopped = false;
  let tickTimer = 0;
  let prefetchTimer = 0;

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
  const ASSETS_LOAD = 'sshpad/assets-load';
  const ASSETS_RESULT = 'sshpad/assets-result';
  const ASSET_CONNECT = 'sshpad/asset-connect';
  const ASSET_CONNECT_RESULT = 'sshpad/asset-connect-result';
  const ASSETS_CANCEL = 'sshpad/assets-cancel';
  const TAB_ACTIVATE = 'sshpad/tab-activate';
  const TAB_ACTIVATE_RESULT = 'sshpad/tab-activate-result';
  const QUICK_CONNECT_TOGGLE = 'sshpad/quick-connect-toggle';
  const FOCUS_TERMINAL = 'sshpad/focus-terminal';
  const MAX_RECORDING_BYTES = 50 * 1024 * 1024;
  const ASSETS_CACHE_TTL_MS = 5 * 60 * 1000;
  const ASSETS_PAGE_SIZE = 200;
  const ASSETS_MAX_CACHED = 1000;
  // A stale cache is served at once and revalidated a little later, so the
  // heavy permission query never races the connect the user is about to make.
  const ASSETS_REFRESH_DELAY_MS = 8000;
  // After a connect, keep asset traffic off the JumpServer API while Luna
  // fetches asset detail, creates the connection token and loads KoKo.
  const CONNECT_QUIET_MS = 20000;
  const KOKO_PATH = /\/koko\/connect\/?$/;
  const LUNA_PATH = /(^|\/)luna(?:\/|$)/;
  // Every upstream selector lives here and nowhere else. When JumpServer
  // changes its DOM, this table is the only thing that needs editing.
  const SELECTORS = {
    host: '[data-sshpad]',
    pane: '.sub-view',
    batchInput: '.batch-input',
    activeTab: '.tabs li.active, .tabs .active',
    tabs: '.tabs li',
  };
  const TICK = 1000;

  const fail = reason => ({ ok: false, reason, target: null, textLimit: 0 });
  const textEncoder = new TextEncoder();

  function post(payload) {
    if (stopped) return;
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

  const boundLoadFrames = new WeakSet();
  const boundShortcutDocs = new WeakSet();
  function bindFrameShortcuts(frame) {
    if (!boundLoadFrames.has(frame)) {
      boundLoadFrames.add(frame);
      frame.addEventListener('load', () => bindFrameShortcuts(frame), { signal: life.signal });
    }
    let frameDoc;
    try { frameDoc = frame.contentDocument; } catch { return; }
    if (!frameDoc || boundShortcutDocs.has(frameDoc)) return;
    boundShortcutDocs.add(frameDoc);
    try {
      frameDoc.addEventListener('keydown', event => {
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.code !== 'KeyK') return;
        event.preventDefault();
        event.stopPropagation();
        post({ tag: QUICK_CONNECT_TOGGLE });
      }, { capture: true, signal: life.signal });
    } catch { /* cross-origin or torn-down iframe */ }
  }

  function kokoFrames() {
    const frames = [];
    for (const frame of document.querySelectorAll('iframe')) {
      let url;
      try { url = new URL(frame.src); } catch { continue; }
      if (url.origin !== location.origin || !KOKO_PATH.test(url.pathname)) continue;
      if (!rendered(frame)) continue;
      bindFrameShortcuts(frame);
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
    // Bind Alt+K on every visible KoKo iframe even before split/single checks.
    const frames = kokoFrames();
    // Inactive tabs keep their panes mounted, so only rendered ones count.
    const panes = [...document.querySelectorAll(SELECTORS.pane)].filter(rendered);
    if (panes.length > 1) return { state: fail('当前标签有分屏。') };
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

  // ---- Quick Connect: assets, native zTree connect & tab switching ---------
  let assetsCache = { orgId: '', fetchedAt: 0, assets: [], total: 0, partial: false, key: '' };
  let inFlightAssetsPromise = null;
  let inFlightOrgId = '';
  let listAbort = null;
  let searchAbort = null;
  let refreshTimer = 0;
  let quietUntil = 0;

  const isAbort = error => error?.name === 'AbortError';

  function abortSearch() {
    if (searchAbort) { searchAbort.abort(); searchAbort = null; }
  }

  function abortAssetRequests() {
    abortSearch();
    if (listAbort) { listAbort.abort(); listAbort = null; }
    if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = 0; }
    if (prefetchTimer) { clearTimeout(prefetchTimer); prefetchTimer = 0; }
  }

  function readCookie(name) {
    const prefix = name + '=';
    for (const part of String(document.cookie || '').split(';')) {
      const trimmed = part.trim();
      if (!trimmed.startsWith(prefix)) continue;
      const raw = trimmed.slice(prefix.length);
      try { return decodeURIComponent(raw); } catch { return raw; }
    }
    return '';
  }

  function currentOrgId() {
    return readCookie('X-JMS-LUNA-ORG') || readCookie('X-JMS-ORG') || '';
  }

  function listOpenTabs() {
    const tabs = [];
    for (const li of document.querySelectorAll(SELECTORS.tabs)) {
      const tabId = li.id || '';
      const label = (li.textContent || '').replace(/\s+/g, ' ').trim();
      if (!tabId || !label) continue;
      tabs.push({ tabId, label, active: li.classList.contains('active') });
    }
    return tabs;
  }

  function normalizeAsset(raw) {
    if (!raw || typeof raw !== 'object' || !raw.id) return null;
    return {
      id: String(raw.id),
      name: String(raw.name || ''),
      address: String(raw.address || ''),
      platform: String(raw.platform?.name || ''),
      platformType: String(raw.type?.value || ''),
      category: String(raw.category?.value || ''),
      categoryLabel: String(raw.category?.label || ''),
      typeLabel: String(raw.type?.label || ''),
      nodes: Array.isArray(raw.nodes)
        ? raw.nodes.map(node => String(node?.name || '')).filter(Boolean)
        : [],
      comment: String(raw.comment || ''),
      orgId: String(raw.org_id || ''),
      orgName: String(raw.org_name || ''),
      isActive: raw.is_active !== false,
      connectivity: String(raw.connectivity?.value || ''),
    };
  }

  async function fetchAssetsPage(url, headers, signal) {
    const response = await fetch(url, { credentials: 'include', headers, signal });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  // `parallel` is used only when the user is staring at an empty palette;
  // background refreshes stay serial so they never burst the JumpServer API.
  async function fetchAssetList(orgId, { parallel = false } = {}) {
    if (inFlightAssetsPromise && inFlightOrgId === orgId) {
      return inFlightAssetsPromise;
    }
    const headers = { Accept: 'application/json' };
    if (orgId) headers['X-JMS-ORG'] = orgId;
    inFlightOrgId = orgId;
    const controller = new AbortController();
    listAbort = controller;
    const { signal } = controller;
    const pageUrl = offset => `/api/v1/perms/users/self/assets/?limit=${ASSETS_PAGE_SIZE}&offset=${offset}`;
    const promise = (async () => {
      const first = await fetchAssetsPage(pageUrl(0), headers, signal);
      const firstRows = Array.isArray(first) ? first : (Array.isArray(first?.results) ? first.results : []);
      const total = Array.isArray(first) ? firstRows.length : (Number.isFinite(first?.count) ? first.count : firstRows.length);
      const rawAll = [...firstRows];

      if (!Array.isArray(first) && rawAll.length < total && total <= ASSETS_MAX_CACHED) {
        const pageCount = Math.min(5, Math.ceil(total / ASSETS_PAGE_SIZE));
        if (parallel) {
          const offsets = [];
          for (let page = 1; page < pageCount; page++) offsets.push(page * ASSETS_PAGE_SIZE);
          const pages = await Promise.all(offsets.map(offset => fetchAssetsPage(pageUrl(offset), headers, signal)));
          for (const next of pages) {
            const rows = Array.isArray(next?.results) ? next.results : [];
            rawAll.push(...rows);
          }
        } else {
          for (let page = 1; page < pageCount && rawAll.length < total; page++) {
            const next = await fetchAssetsPage(pageUrl(page * ASSETS_PAGE_SIZE), headers, signal);
            const rows = Array.isArray(next?.results) ? next.results : [];
            if (!rows.length) break;
            rawAll.push(...rows);
          }
        }
      }

      const seenIds = new Set();
      const assets = [];
      for (const item of rawAll) {
        const asset = normalizeAsset(item);
        if (!asset || seenIds.has(asset.id)) continue;
        seenIds.add(asset.id);
        assets.push(asset);
      }
      const partial = total > assets.length;
      const key = JSON.stringify([total, partial, assets]);
      assetsCache = { orgId, fetchedAt: Date.now(), assets, total, partial, key };
      return assetsCache;
    })();
    inFlightAssetsPromise = promise;
    try {
      return await promise;
    } finally {
      if (inFlightAssetsPromise === promise) {
        inFlightAssetsPromise = null;
        inFlightOrgId = '';
      }
      if (listAbort === controller) listAbort = null;
    }
  }

  function prefetchAssets() {
    prefetchTimer = 0;
    if (stopped || document.hidden || !LUNA_PATH.test(location.pathname)) return;
    const wait = quietUntil - Date.now();
    if (wait > 0) { prefetchTimer = setTimeout(prefetchAssets, wait); return; }
    const orgId = currentOrgId();
    if (assetsCache.fetchedAt && assetsCache.orgId === orgId) return;
    fetchAssetList(orgId).catch(() => {});
  }

  function scheduleRefresh(orgId) {
    if (refreshTimer) clearTimeout(refreshTimer);
    const delay = Math.max(ASSETS_REFRESH_DELAY_MS, quietUntil - Date.now());
    refreshTimer = setTimeout(() => {
      refreshTimer = 0;
      if (stopped || currentOrgId() !== orgId) return;
      if (document.hidden || Date.now() < quietUntil) { scheduleRefresh(orgId); return; }
      if (assetsCache.orgId === orgId && Date.now() - assetsCache.fetchedAt < ASSETS_CACHE_TTL_MS) return;
      const cachedKey = assetsCache.key;
      fetchAssetList(orgId).then(updated => {
        if (updated.key === cachedKey) return;
        post({
          tag: ASSETS_RESULT,
          requestId: null,
          ok: true,
          mode: 'list',
          assets: updated.assets,
          total: updated.total,
          partial: updated.partial,
          openTabs: listOpenTabs(),
        });
      }).catch(() => {});
    }, delay);
  }

  async function loadAssets({ force = false, search = '', requestId = null } = {}) {
    if (stopped) return;
    if (!LUNA_PATH.test(location.pathname)) {
      post({ tag: ASSETS_RESULT, requestId, ok: false, reason: '当前页面不是 Luna 终端。' });
      return;
    }
    const orgId = currentOrgId();
    const headers = { Accept: 'application/json' };
    if (orgId) headers['X-JMS-ORG'] = orgId;
    const trimmedSearch = typeof search === 'string' ? search.trim() : '';

    try {
      if (trimmedSearch) {
        // Only the latest keystroke matters; drop the request it supersedes so
        // slow server-side searches never pile up on JumpServer.
        abortSearch();
        const controller = new AbortController();
        searchAbort = controller;
        const url = `/api/v1/perms/users/self/assets/?search=${encodeURIComponent(trimmedSearch)}&limit=50`;
        let data;
        try {
          data = await fetchAssetsPage(url, headers, controller.signal);
        } finally {
          if (searchAbort === controller) searchAbort = null;
        }
        const list = Array.isArray(data) ? data : (Array.isArray(data?.results) ? data.results : []);
        const assets = list.map(normalizeAsset).filter(Boolean);
        const total = Number.isFinite(data?.count) ? data.count : assets.length;
        post({
          tag: ASSETS_RESULT,
          requestId,
          ok: true,
          mode: 'search',
          assets,
          total,
          partial: total > assets.length,
          openTabs: listOpenTabs(),
        });
        return;
      }

      if (!force && assetsCache.fetchedAt && assetsCache.orgId === orgId) {
        const age = Date.now() - assetsCache.fetchedAt;
        post({
          tag: ASSETS_RESULT,
          requestId,
          ok: true,
          mode: 'list',
          assets: assetsCache.assets,
          total: assetsCache.total,
          partial: assetsCache.partial,
          openTabs: listOpenTabs(),
        });
        if (age >= ASSETS_CACHE_TTL_MS) scheduleRefresh(orgId);
        return;
      }

      const loaded = await fetchAssetList(orgId, { parallel: true });
      post({
        tag: ASSETS_RESULT,
        requestId,
        ok: true,
        mode: 'list',
        assets: loaded.assets,
        total: loaded.total,
        partial: loaded.partial,
        openTabs: listOpenTabs(),
      });
    } catch (error) {
      // Superseded or cancelled for a connect: nobody is waiting for this.
      if (isAbort(error)) return;
      const status = error?.status;
      const reason = status === 401 || status === 403
        ? '当前登录会话已失效或无权读取资产列表，请刷新页面。'
        : (status ? `读取资产列表失败（HTTP ${status}）。` : '读取资产列表失败，请检查网络连接。');
      post({ tag: ASSETS_RESULT, requestId, ok: false, reason });
    }
  }

  // Luna is an Angular app: probe.js's message listener runs outside NgZone
  // (registered at document_start before zone.js patches addEventListener), so
  // calling AssetTree's onClick directly leaves Angular unaware of the new tab
  // until an unrelated in-zone event (mouse move / timer) triggers change
  // detection. Entering Angular's Zone makes the view render immediately.
  function findAngularZone() {
    if (typeof window.Zone === 'undefined') return null;
    if (window.Zone.current?.name === 'angular') return window.Zone.current;
    const targets = [
      document.getElementById('AssetTree'),
      document.querySelector('app-root'),
      document.querySelector(SELECTORS.tabs),
      document.body,
      document,
      window,
    ];
    for (const target of targets) {
      if (!target) continue;
      let keys;
      try { keys = Object.getOwnPropertyNames(target); } catch { continue; }
      for (const key of keys) {
        if (!key.startsWith('__zone_symbol__')) continue;
        const tasks = target[key];
        if (!Array.isArray(tasks)) continue;
        for (const task of tasks) {
          if (task?.zone?.name === 'angular' && typeof task.zone.run === 'function') {
            return task.zone;
          }
        }
      }
    }
    return null;
  }

  function connectAsset(asset) {
    if (!LUNA_PATH.test(location.pathname)) {
      post({ tag: ASSET_CONNECT_RESULT, ok: false, reason: '当前页面不是 Luna 终端。' });
      return;
    }
    if (!asset || typeof asset.id !== 'string' || !asset.id) {
      post({ tag: ASSET_CONNECT_RESULT, ok: false, reason: '无效的资产目标。' });
      return;
    }
    if (asset.isActive === false) {
      post({ tag: ASSET_CONNECT_RESULT, ok: false, reason: '该资产已禁用。' });
      return;
    }
    const jq = window.$ || window.jQuery;
    const tree = jq?.fn?.zTree?.getZTreeObj?.('AssetTree');
    const onClick = tree?.setting?.callback?.onClick;
    if (typeof onClick !== 'function') {
      post({ tag: ASSET_CONNECT_RESULT, ok: false, reason: '当前 Luna 页面未找到资产树连接入口，请刷新页面。' });
      return;
    }

    let existing = null;
    try {
      const byParam = typeof tree.getNodeByParam === 'function' ? tree.getNodeByParam('id', asset.id) : null;
      if (byParam && !byParam.isParent) {
        existing = byParam;
      } else {
        const all = typeof tree.transformToArray === 'function' ? tree.transformToArray(tree.getNodes?.() || []) : [];
        existing = all.find(node => !node?.isParent && (node?.id === asset.id || node?.meta?.data?.id === asset.id)) || null;
      }
    } catch { /* ignore zTree lookup errors and fall back to synthetic node */ }

    const node = existing || {
      id: asset.id,
      name: asset.name || '',
      title: asset.address || asset.name || '',
      isParent: false,
      chkDisabled: false,
      meta: {
        type: 'asset',
        data: {
          id: asset.id,
          name: asset.name || '',
          address: asset.address || '',
          platform_type: asset.platformType || '',
          category: asset.category || '',
        },
      },
    };

    // Free the JumpServer API for Luna's own connect requests (asset detail,
    // connection token, KoKo bootstrap) instead of making them queue behind
    // our heavy permission queries.
    abortAssetRequests();
    quietUntil = Date.now() + CONNECT_QUIET_MS;

    try {
      const ngZone = findAngularZone();
      if (ngZone) ngZone.run(() => onClick(null, 'AssetTree', node, 1));
      else onClick(null, 'AssetTree', node, 1);
      post({ tag: ASSET_CONNECT_RESULT, ok: true, assetId: asset.id, name: asset.name || '' });
    } catch {
      post({ tag: ASSET_CONNECT_RESULT, ok: false, reason: '触发 Luna 连接失败，请从左侧资产树手动连接。' });
    }
  }

  function activateTab(tabId) {
    if (!LUNA_PATH.test(location.pathname) || typeof tabId !== 'string' || !tabId) {
      post({ tag: TAB_ACTIVATE_RESULT, ok: false, reason: '无法切换目标标签页。' });
      return;
    }
    const tabs = [...document.querySelectorAll(SELECTORS.tabs)];
    const target = tabs.find(li => li.id === tabId);
    if (!target) {
      post({ tag: TAB_ACTIVATE_RESULT, ok: false, reason: '目标标签页已关闭。' });
      return;
    }
    const trigger = target.querySelector('button, a') || target;
    trigger.click();
    schedule();
    post({ tag: TAB_ACTIVATE_RESULT, ok: true, tabId });
  }

  function focusActiveTerminal() {
    const frames = kokoFrames();
    if (frames.length !== 1) return;
    try {
      frames[0].contentWindow?.postMessage({ name: 'FOCUS' }, location.origin);
    } catch { /* ignore */ }
  }

  // The socket can close without Luna or the DOM changing at all, so its own
  // events are the only trustworthy close signal.
  let boundSocket = null;
  function bindSocket(connection) {
    const socket = connection?.socket;
    if (!socket || socket === boundSocket || typeof socket.addEventListener !== 'function') return;
    boundSocket = socket;
    for (const type of ['open', 'close', 'error']) socket.addEventListener(type, schedule, { signal: life.signal });
  }

  let timer = 0;
  let last = '';
  function publish(state) {
    if (stopped) return;
    const key = JSON.stringify(state);
    if (key === last) return;
    last = key;
    try {
      window.postMessage({ tag: MESSAGE, state }, location.origin);
    } catch { /* never let a hostile page break the probe */ }
  }

  function run() {
    if (stopped) return;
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
    if (stopped || timer) return;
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
    if (stopped) return;
    observer.observe(document.documentElement, {
      childList: true, subtree: true,
      attributes: true, attributeFilter: ['class', 'hidden', 'style', 'src'],
    });
    const onActivity = event => {
      if (event.target instanceof Element && event.target.closest(SELECTORS.host)) return;
      schedule();
    };
    addEventListener('focusin', onActivity, { capture: true, passive: true, signal: life.signal });
    addEventListener('pointerdown', onActivity, { capture: true, passive: true, signal: life.signal });
    addEventListener('pageshow', schedule, { capture: true, passive: true, signal: life.signal });
    addEventListener('popstate', schedule, { signal: life.signal });
    addEventListener('hashchange', schedule, { signal: life.signal });
    addEventListener('online', schedule, { signal: life.signal });
    addEventListener('offline', schedule, { signal: life.signal });
    document.addEventListener('visibilitychange', schedule, { signal: life.signal });
    // Structural properties such as readyState change without any event, so a
    // cheap in-page tick backs the observer up. It costs no IPC and does not
    // wake the service worker.
    tickTimer = setInterval(() => { if (!document.hidden) run(); }, TICK);
    if (LUNA_PATH.test(location.pathname)) prefetchTimer = setTimeout(prefetchAssets, 1200);
    run();
  }

  addEventListener('message', event => {
    if (stopped || event.source !== window || event.origin !== location.origin) return;
    const tag = event.data?.tag;
    if (tag === REQUEST) { run(); return; }
    if (tag === RECORD_START) { startRecording(event.data?.target ?? null); return; }
    if (tag === RECORD_STOP) { stopRecording('user'); return; }
    if (tag === RECORD_DUMP) { dumpBuffer(event.data?.target ?? null); return; }
    if (tag === RECORD_QUERY) { emitRecordState(); return; }
    if (tag === ASSETS_LOAD) { loadAssets(event.data || {}); return; }
    if (tag === ASSET_CONNECT) { connectAsset(event.data?.asset ?? null); return; }
    if (tag === ASSETS_CANCEL) { abortSearch(); return; }
    if (tag === TAB_ACTIVATE) { activateTab(event.data?.tabId ?? ''); return; }
    if (tag === FOCUS_TERMINAL) { focusActiveTerminal(); }
  }, { signal: life.signal });

  function teardown() {
    if (stopped) return;
    stopped = true;
    life.abort();
    observer.disconnect();
    if (timer) { clearTimeout(timer); timer = 0; }
    if (tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
    abortAssetRequests();
    if (rec) {
      const active = rec;
      rec = null;
      if (active.statsTimer) clearInterval(active.statsTimer);
      if (active.terminal && active.wrappedWrite && active.terminal.write === active.wrappedWrite) {
        active.terminal.write = active.origWrite;
      }
      if (active.socket && typeof active.socket.removeEventListener === 'function') {
        if (active.onSocketMessage) active.socket.removeEventListener('message', active.onSocketMessage);
        if (active.onSocketClose) active.socket.removeEventListener('close', active.onSocketClose);
      }
    }
    if (window.__lunaQuickSample === sample) delete window.__lunaQuickSample;
    if (window.__lunaQuickProbeTeardown === teardown) delete window.__lunaQuickProbeTeardown;
  }

  // Called by lunaOperation before every delivery so the token it compares is
  // the same one the bar displayed.
  window.__lunaQuickSample = sample;
  window.__lunaQuickProbeTeardown = teardown;
  window.__lunaQuickProbeReady = true;
  window.__lunaQuickProbeGen = (Number(window.__lunaQuickProbeGen) || 0) + 1;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true, signal: life.signal });
  } else {
    start();
  }
})();