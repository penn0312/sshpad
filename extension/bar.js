// Injected into Luna as a dynamically registered content script.
// Deliberately plain: MV3 content scripts are not modules, so this file must
// stay import-free. The few view rules it shares with catalog.js (filtering)
// are mirrored here; the worker computes everything else the bar needs.
(() => {
  const host = document.createElement('aside');
  host.dataset.sshpad = '';
  host.setAttribute('aria-label', 'SSH 命令面板');
  // Open, so the bar can be inspected in devtools when someone reports a
  // JumpServer version that renders it wrong.
  const shadow = host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host {
      all: initial; display: block; flex: 0 0 auto; min-width: 0; position: relative;
      color-scheme: dark;
      /* Design tokens. Luna's terminal chrome is near-black; --bg also adopts
         Luna's adjacent footer colour at runtime when it is an opaque dark tone. */
      --bg: #141920;
      --sunken: #0e1218;
      --line: #2a3442;
      --line-soft: #232c38;
      --text: #e6edf6;
      --muted: #8fa2b8;
      --btn: #212a36;
      --btn-line: #3d4d61;
      --accent: #6aa4ee;
      --danger: #ff9ca0;
      --warn: #e0a34a;
      --ok: #7fb98f;
      --busy: #9fc6f5;
      color: var(--text); background: var(--bg);
      border-top: 1px solid var(--line); font: 12px/1.4 system-ui, -apple-system, sans-serif;
    }
    :host([data-floating]) { position: fixed; bottom: 0; inset-inline: 0; z-index: 1000; }
    [hidden] { display: none !important; }

    .search {
      flex: 0 1 170px; min-width: 0; font: inherit; color: inherit;
      padding: 2px 7px; border-radius: 4px; border: 1px solid var(--line-soft);
      background: var(--sunken); -webkit-appearance: none; appearance: none;
    }
    .search:focus { border-color: var(--accent); }
    .search:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }

    .bar { display: flex; align-items: flex-start; gap: 4px; }
    .groups {
      display: flex; flex: 1 1 auto; flex-wrap: wrap; gap: 4px 6px; min-width: 0;
      max-height: 35vh; overflow: auto; padding: 4px 0 5px 8px;
      align-content: flex-start;
    }
    .group { display: contents; }
    /* display:contents lets the buttons pack tightly across lines while the
       group label stays glued to the group's first button. Groups are separated
       by space, not a rule: against coloured buttons a hairline reads as an
       artefact rather than as structure. */
    .group-start {
      display: inline-flex; align-items: center; max-width: 100%; min-width: 0;
      margin-inline-start: 12px; gap: 4px;
    }
    .group:first-child > .group-start { margin-inline-start: 0; }
    .command { max-width: 100%; min-width: 0; }

    button {
      font: inherit; padding: 3px 8px; color: inherit; cursor: pointer; position: relative;
      border: 1px solid var(--btn-line); background: var(--btn); border-radius: 4px;
      white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis;
      transition: filter .12s, border-color .12s, box-shadow .12s;
    }
    /* Colour presets. The dark values are the original palette. */
    button[data-color="blue"] { --button-bg: #184575; --button-border: #669de6; }
    button[data-color="green"] { --button-bg: #124c3c; --button-border: #63cba0; }
    button[data-color="amber"] { --button-bg: #513916; --button-border: #efbd68; }
    button[data-color="purple"] { --button-bg: #43285f; --button-border: #ba99e8; }
    button[data-color="red"] { --button-bg: #7d222b; --button-border: #ff9ca0; --button-fg: #fff3f4; }
    button[data-color] { background: var(--button-bg, var(--btn)); border-color: var(--button-border, var(--btn-line)); color: var(--button-fg, inherit); }
    button:enabled:hover { filter: brightness(1.12) saturate(1.1); }
    button:disabled { opacity: .5; cursor: default; }

    /* Left accent rather than a glyph: even a pseudo-element's text joins the
       accessible name, which would corrupt the button label. */
    button[data-credential] { box-shadow: inset 2px 0 0 var(--warn); padding-inline-start: 7px; }

    /* A credential shortcut asks for a second click: pulse the ring and drain a
       bar along the bottom edge so the 4 second window is visible. */
    button.armed { border-color: var(--danger); box-shadow: 0 0 0 2px var(--danger); animation: pulse .9s ease-in-out infinite; }
    button.armed::after {
      content: ''; position: absolute; left: 0; bottom: 0; height: 2px; width: 100%;
      background: var(--danger); transform-origin: left; animation: drain 4s linear forwards;
    }
    /* Send feedback without touching the label: success flashes green, a refusal
       shakes. Neither changes the button's text or size. */
    button[data-result="ok"] { animation: sent .8s ease-out; }
    button[data-result="error"] { animation: shake .35s ease-in-out; }
    @keyframes pulse { 50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--danger) 45%, transparent); } }
    @keyframes drain { to { transform: scaleX(0); } }
    @keyframes sent {
      0% { box-shadow: 0 0 0 0 var(--ok); border-color: var(--ok); }
      30% { box-shadow: 0 0 0 3px var(--ok); border-color: var(--ok); }
      100% { box-shadow: 0 0 0 0 transparent; }
    }
    @keyframes shake { 20%, 60% { translate: -2px 0; } 40%, 80% { translate: 2px 0; } }
    @media (prefers-reduced-motion: reduce) {
      button.armed, button.armed::after, button[data-result] { animation: none; }
      button.armed::after { transform: none; }
    }

    /* Group label doubles as the fold toggle. */
    .label {
      flex: 0 1 auto; max-width: 11em; padding: 3px 4px; color: var(--muted);
      border: 0; background: none; display: inline-flex; align-items: center; gap: 4px;
    }
    .label:enabled:hover { color: var(--text); filter: none; }
    .label::before {
      content: ''; flex: none; width: 0; height: 0;
      border: 4px solid transparent; border-top-color: currentColor; border-bottom-width: 0;
      transition: rotate .12s;
    }
    .label[aria-expanded="false"]::before { rotate: -90deg; }
    .count {
      flex: none; font-size: 10px; padding: 0 5px; border-radius: 8px;
      border: 1px solid var(--line); color: var(--muted);
    }

    /* Compact by design: the bar is terminal chrome, so the search and settings
       affordances must not eat a row of their own. The column keeps them out of
       the buttons' wrap calculation entirely. */
    .tools {
      display: inline-flex; align-items: center; gap: 4px;
      flex: 0 0 auto; padding: 4px 8px 5px 4px;
    }
    .icon {
      display: inline-flex; align-items: center; justify-content: center;
      padding: 3px 5px; line-height: 1;
      border: 1px solid var(--line-soft); background: var(--sunken); color: var(--muted);
    }
    .icon svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .icon:hover { color: var(--text); }
    .rec-btn, .save-retry-btn {
      gap: 4px; padding: 3px 7px; font-size: 11px; white-space: nowrap;
    }
    .rec-dot { width: 7px; height: 7px; border-radius: 50%; background: #e05359; flex: none; }
    .rec-btn[data-recording] {
      border-color: var(--danger); color: var(--danger);
      background: color-mix(in srgb, var(--danger) 14%, var(--sunken));
    }
    .rec-btn[data-recording] .rec-dot { border-radius: 1px; animation: rec-pulse 1.1s ease-in-out infinite; }
    .save-retry-btn { border-color: var(--warn); color: var(--warn); }
    @keyframes rec-pulse { 50% { opacity: .45; } }
    @media (prefers-reduced-motion: reduce) {
      .rec-btn[data-recording] .rec-dot { animation: none; }
    }
    /* The field only exists while filtering; otherwise it is a small affordance. */
    .search { display: none; }
    .tools[data-open] .search { display: block; flex: 1 1 190px; }
    .tools[data-open] .icon[data-role="search"] { display: none; }

    /* The status floats over the terminal's edge instead of taking a row, so a
       message appearing or clearing never moves the terminal. */
    .status {
      position: absolute; bottom: calc(100% + 6px); inset-inline-start: 8px;
      max-width: calc(100% - 16px); box-sizing: border-box; padding: 4px 10px;
      border-radius: 6px; border: 1px solid var(--line); border-inline-start-width: 3px;
      background: var(--bg); color: var(--text); box-shadow: 0 4px 14px rgb(0 0 0 / .25);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; pointer-events: none;
    }
    .status:empty { display: none; }
    .status[data-level="error"] { border-color: var(--warn); color: var(--warn); }
    .status[data-level="busy"] { border-color: var(--busy); color: var(--busy); }
    .status[data-level="ok"] { border-color: var(--ok); color: var(--ok); }
    .status[data-level="idle"] { color: var(--muted); }

    @media (max-width: 560px) {
      .bar { flex-wrap: wrap; }
      .groups { padding-inline-end: 8px; }
      .tools { margin-inline-start: auto; }
    }

    .qc-btn { gap: 4px; padding: 3px 7px; font-size: 11px; white-space: nowrap; }
    .qc-backdrop {
      position: fixed; inset: 0; z-index: 2147483647;
      display: flex; align-items: flex-start; justify-content: center;
      padding: min(12vh, 88px) 16px 24px;
      background: rgb(8 12 18 / .62);
    }
    .qc-dialog {
      width: min(600px, 100%); max-height: min(72vh, 520px);
      display: flex; flex-direction: column;
      background: var(--bg); color: var(--text);
      border: 1px solid var(--btn-line); border-radius: 10px;
      box-shadow: 0 20px 48px rgb(0 0 0 / .55); overflow: hidden;
      contain: layout style paint;
    }
    .qc-head {
      display: flex; align-items: center; gap: 8px; padding: 10px 12px;
      border-bottom: 1px solid var(--line); background: var(--sunken);
    }
    .qc-head svg {
      width: 15px; height: 15px; flex: none; color: var(--muted);
      fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
    }
    .qc-input {
      flex: 1 1 auto; min-width: 0; border: 0; outline: none; background: transparent;
      color: var(--text); font: 14px/1.4 system-ui, -apple-system, sans-serif;
      -webkit-appearance: none; appearance: none;
    }
    .qc-input::placeholder { color: var(--muted); }
    .qc-refresh { padding: 3px 7px; font-size: 11px; flex: none; }
    .qc-kbd {
      flex: none; padding: 1px 5px; border-radius: 4px;
      border: 1px solid var(--line); background: var(--bg); color: var(--muted);
      font: 10px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .qc-list {
      flex: 1 1 auto; overflow: auto; padding: 6px;
      display: flex; flex-direction: column; gap: 2px;
    }
    .qc-item {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 7px 10px; border-radius: 6px; border: 1px solid transparent;
      cursor: pointer; user-select: none;
    }
    .qc-item:hover { background: color-mix(in srgb, var(--btn) 65%, transparent); }
    .qc-item[aria-selected="true"] {
      background: color-mix(in srgb, var(--accent) 18%, var(--btn));
      border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
    }
    .qc-item[data-disabled="true"] { opacity: .55; }
    .qc-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; }
    .qc-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .qc-name {
      font-weight: 600; font-size: 13px; color: var(--text);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .qc-addr {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px; color: var(--accent); flex: none;
    }
    .qc-sub {
      font-size: 11px; color: var(--muted);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .qc-tags { display: flex; align-items: center; gap: 6px; flex: none; }
    .qc-badge {
      font-size: 10px; padding: 1px 6px; border-radius: 999px;
      border: 1px solid var(--line); color: var(--muted); white-space: nowrap;
    }
    .qc-badge[data-kind="recent"] {
      border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
      color: var(--accent);
    }
    .qc-badge[data-kind="disabled"] {
      border-color: color-mix(in srgb, var(--warn) 45%, var(--line));
      color: var(--warn);
    }
    .qc-switch {
      padding: 2px 8px; font-size: 11px;
      border-color: color-mix(in srgb, var(--ok) 55%, var(--btn-line));
      color: var(--ok); background: color-mix(in srgb, var(--ok) 12%, var(--btn));
    }
    .qc-empty, .qc-error {
      padding: 22px 12px; text-align: center; color: var(--muted); font-size: 12px;
    }
    .qc-error { color: var(--warn); }
    .qc-foot {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 6px 12px; border-top: 1px solid var(--line); background: var(--sunken);
      color: var(--muted); font-size: 11px;
    }
    .qc-foot-warn { color: var(--warn); }
  `);
  shadow.adoptedStyleSheets = [sheet];

  const SVG = 'http://www.w3.org/2000/svg';
  function icon(parts) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    for (const [tag, attributes] of parts) {
      const node = document.createElementNS(SVG, tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      svg.append(node);
    }
    return svg;
  }
  const SEARCH_ICON = [['circle', { cx: 7, cy: 7, r: 4.5 }], ['path', { d: 'M10.5 10.5 14 14' }]];
  const SETTINGS_ICON = [
    ['path', { d: 'M2 4.5h6M12 4.5h2M2 11.5h2M8 11.5h6' }],
    ['circle', { cx: 10, cy: 4.5, r: 1.8 }], ['circle', { cx: 6, cy: 11.5, r: 1.8 }],
  ];
  const DUMP_ICON = [
    ['path', { d: 'M8 2.5v7M5.2 6.8 8 9.6l2.8-2.8' }],
    ['path', { d: 'M3 11.5v1.8a.7.7 0 0 0 .7.7h8.6a.7.7 0 0 0 .7-.7v-1.8' }],
  ];
  const CONNECT_ICON = [
    ['path', { d: 'M3 4.5 6.5 8 3 11.5M8.5 11.5H13' }],
  ];

  const tools = document.createElement('span');
  tools.className = 'tools';

  const connectBtn = document.createElement('button');
  connectBtn.type = 'button';
  connectBtn.className = 'icon qc-btn';
  connectBtn.dataset.role = 'quick-connect';
  const connectLabel = document.createElement('span');
  connectLabel.textContent = '连接';
  connectBtn.append(icon(CONNECT_ICON), connectLabel);
  connectBtn.title = '快捷连接终端（Alt+K）';
  connectBtn.setAttribute('aria-label', '快捷连接终端');

  const recordBtn = document.createElement('button');
  recordBtn.type = 'button';
  recordBtn.className = 'icon rec-btn';
  recordBtn.dataset.role = 'record';
  const recDot = document.createElement('span');
  recDot.className = 'rec-dot';
  recDot.setAttribute('aria-hidden', 'true');
  const recLabel = document.createElement('span');
  recLabel.textContent = '录制';
  recordBtn.append(recDot, recLabel);
  recordBtn.title = '开始录制终端输出';
  recordBtn.setAttribute('aria-label', '开始录制终端输出');

  const dumpBtn = document.createElement('button');
  dumpBtn.type = 'button';
  dumpBtn.className = 'icon';
  dumpBtn.dataset.role = 'dump';
  dumpBtn.append(icon(DUMP_ICON));
  dumpBtn.title = '导出当前终端缓冲区';
  dumpBtn.setAttribute('aria-label', '导出终端缓冲');

  const retrySaveBtn = document.createElement('button');
  retrySaveBtn.type = 'button';
  retrySaveBtn.className = 'icon save-retry-btn';
  retrySaveBtn.dataset.role = 'retry-save';
  retrySaveBtn.textContent = '保存';
  retrySaveBtn.title = '重新选择目录并保存刚才的录制';
  retrySaveBtn.setAttribute('aria-label', '保存待保存的录制');
  retrySaveBtn.hidden = true;

  tools.append(connectBtn, recordBtn, dumpBtn, retrySaveBtn);

  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'search';
  search.placeholder = '筛选命令';
  search.setAttribute('aria-label', '筛选快捷命令');
  const searchToggle = document.createElement('button');
  searchToggle.type = 'button';
  searchToggle.className = 'icon';
  searchToggle.dataset.role = 'search';
  searchToggle.append(icon(SEARCH_ICON));
  searchToggle.title = '筛选命令（快捷键 /）';
  searchToggle.setAttribute('aria-label', '筛选快捷命令');
  const openSearch = () => {
    tools.dataset.open = '';
    search.focus();
  };
  const closeSearch = () => {
    delete tools.dataset.open;
    search.value = '';
    applyFilter();
  };
  searchToggle.addEventListener('click', event => {
    if (event.isTrusted) openSearch();
  });
  tools.append(searchToggle, search);

  const settings = document.createElement('button');
  settings.type = 'button';
  settings.className = 'icon';
  settings.append(icon(SETTINGS_ICON));
  settings.title = '命令库设置';
  settings.setAttribute('aria-label', '命令库设置');

  const groupArea = document.createElement('div');
  groupArea.className = 'groups';

  tools.append(settings);

  const bar = document.createElement('div');
  bar.className = 'bar';
  bar.append(groupArea, tools);

  const notice = document.createElement('div');
  notice.className = 'status';
  notice.setAttribute('role', 'status');

  const qcBackdrop = document.createElement('div');
  qcBackdrop.className = 'qc-backdrop';
  qcBackdrop.hidden = true;

  const qcDialog = document.createElement('div');
  qcDialog.className = 'qc-dialog';
  qcDialog.setAttribute('role', 'dialog');
  qcDialog.setAttribute('aria-modal', 'true');
  qcDialog.setAttribute('aria-label', '快捷连接终端');

  const qcHead = document.createElement('div');
  qcHead.className = 'qc-head';
  const qcInput = document.createElement('input');
  qcInput.type = 'search';
  qcInput.className = 'qc-input';
  qcInput.placeholder = '搜索主机名、IP、分组或备注…（空格多词）';
  qcInput.setAttribute('aria-label', '搜索终端资产');
  const qcRefreshBtn = document.createElement('button');
  qcRefreshBtn.type = 'button';
  qcRefreshBtn.className = 'icon qc-refresh';
  qcRefreshBtn.textContent = '刷新';
  qcRefreshBtn.title = '刷新资产列表';
  qcRefreshBtn.setAttribute('aria-label', '刷新资产列表');
  const qcEscKbd = document.createElement('kbd');
  qcEscKbd.className = 'qc-kbd';
  qcEscKbd.textContent = 'Esc';
  qcHead.append(icon(SEARCH_ICON), qcInput, qcRefreshBtn, qcEscKbd);

  const qcList = document.createElement('div');
  qcList.className = 'qc-list';
  qcList.setAttribute('role', 'listbox');
  qcList.setAttribute('aria-label', '终端资产列表');

  const qcFoot = document.createElement('div');
  qcFoot.className = 'qc-foot';
  const qcHint = document.createElement('span');
  qcHint.textContent = '↑↓ 选择 · Enter 连接 · Esc 关闭';
  const qcCount = document.createElement('span');
  qcFoot.append(qcHint, qcCount);

  qcDialog.append(qcHead, qcList, qcFoot);
  qcBackdrop.append(qcDialog);

  shadow.append(bar, notice, qcBackdrop);

  let detached = false;
  let catalog = { groups: [], total: 0 };
  let filtered = catalog;
  let rows = [];
  let status = {};
  let revisionKey;
  let loading = true;
  let executing = false;
  let feedback = '';
  let feedbackLevel = 'error';
  let armed = null;
  let armedTimer = 0;
  let catalogTimer = 0;
  let feedbackTimer = 0;
  let recordingSettings = { dirName: null, cleanAnsi: true, redactSecrets: false };
  let recordingState = null;
  let recordingTickTimer = 0;
  let saving = false;
  let unsavedRecording = null;
  let pendingStopResolver = null;
  let pendingDumpResolver = null;
  let stopHandledManually = false;

  // Quick Connect modal state.
  const RECENT_KEY = 'sshpad:recent-assets';
  let recentAssets = [];
  try {
    const saved = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    if (Array.isArray(saved)) recentAssets = saved.map(String).filter(Boolean).slice(0, 20);
  } catch { /* ignore */ }
  function rememberRecentAsset(id) {
    if (!id) return;
    recentAssets = [id, ...recentAssets.filter(item => item !== id)].slice(0, 20);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recentAssets)); } catch { /* ignore */ }
  }
  let qcOpen = false;
  let qcAssets = [];
  let qcSearchAssets = [];
  let qcFiltered = [];
  let qcOpenTabs = [];
  let qcTotal = 0;
  let qcPartial = false;
  let qcLoading = false;
  let qcError = '';
  let qcSelectedIndex = 0;
  let qcRequestSeq = 0;
  let qcPendingListRequestId = 0;
  let qcPendingSearchRequestId = 0;
  let qcSearchTimer = 0;
  let qcLastRenderFingerprint = '';
  let lastShortcutAt = 0;
  let lastShortcutSource = '';

  // Folded groups survive reloads. Only opaque group ids are stored, in the
  // page's own localStorage, so nothing sensitive is exposed to the page.
  const FOLD_KEY = 'sshpad:folded';
  const folded = new Set();
  try {
    for (const id of JSON.parse(localStorage.getItem(FOLD_KEY) || '[]')) folded.add(String(id));
  } catch { /* storage may be blocked; folding then lasts for the page only */ }
  function saveFolded() {
    try { localStorage.setItem(FOLD_KEY, JSON.stringify([...folded])); } catch { /* ignore */ }
  }

  // The probe only posts on change, so expiry cannot be lazy: it needs its own
  // timer, otherwise a stale message sits on screen until the next event.
  function setFeedback(text, holdMs, level = 'error') {
    if (feedbackTimer) clearTimeout(feedbackTimer);
    feedbackTimer = 0;
    feedback = text;
    feedbackLevel = level;
    if (!holdMs) return;
    feedbackTimer = setTimeout(() => {
      feedbackTimer = 0;
      feedback = '';
      feedbackLevel = 'error';
      paintStatus();
    }, holdMs);
  }

  function formatBytesCompact(bytes) {
    const value = Math.max(0, Number(bytes) || 0);
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatDurationCompact(ms) {
    const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = n => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function paintRecorder() {
    const active = Boolean(recordingState);
    recordBtn.toggleAttribute('data-recording', active);
    if (active) {
      const elapsed = formatDurationCompact(Date.now() - recordingState.startedAt);
      const size = formatBytesCompact(recordingState.bytes);
      recLabel.textContent = `停止 ${elapsed} · ${size}`;
      recordBtn.title = `停止录制并保存（${recordingState.label}）`;
      recordBtn.setAttribute('aria-label', '停止录制并保存');
      recordBtn.disabled = saving;
    } else {
      recLabel.textContent = '录制';
      recordBtn.title = recordingSettings.dirName
        ? `开始录制终端输出（固定目录：${recordingSettings.dirName}）`
        : '开始录制终端输出';
      recordBtn.setAttribute('aria-label', '开始录制终端输出');
      recordBtn.disabled = saving || !status.target;
    }
    dumpBtn.disabled = saving || active || !status.target;
    retrySaveBtn.hidden = !unsavedRecording || active;
    retrySaveBtn.disabled = saving;
  }

  function syncRecordTick() {
    if (recordingState && !recordingTickTimer) {
      recordingTickTimer = setInterval(paintRecorder, 1000);
    } else if (!recordingState && recordingTickTimer) {
      clearInterval(recordingTickTimer);
      recordingTickTimer = 0;
    }
  }

  // Where the bar docks. Tried in order; the last resort is fixed positioning on
  // <body>, so an upstream layout change degrades to a floating bar instead of
  // no bar at all.
  const MOUNT = [
    'app-root elements-content > #content > #winContainer',
    '#winContainer',
    'app-root elements-content > #content',
  ];

  function mountPoint() {
    for (const selector of MOUNT) {
      const node = document.querySelector(selector);
      if (node) return node;
    }
    return null;
  }

  function parseRgb(value) {
    const match = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,/\s]+([\d.]+))?\s*\)$/.exec(value || '');
    if (!match) return null;
    const [, r, g, b, a = '1'] = match;
    return { r: Number(r), g: Number(g), b: Number(b), a: Number(a) };
  }

  // Match Luna's own footer bar right above us when it paints an opaque dark
  // surface; otherwise keep the built-in near-black terminal palette.
  function syncChromeColor() {
    const prev = host.previousElementSibling;
    const candidates = [
      prev?.querySelector?.('.footer-bar'),
      prev?.querySelector?.('.content-footer'),
      prev,
      host.parentElement,
    ];
    for (const node of candidates) {
      if (!node) continue;
      const rgb = parseRgb(getComputedStyle(node).backgroundColor);
      if (!rgb || rgb.a < 0.95) continue;
      if (rgb.r <= 56 && rgb.g <= 64 && rgb.b <= 76) {
        host.style.setProperty('--bg', `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`);
        return;
      }
    }
    host.style.removeProperty('--bg');
  }

  const life = new AbortController();

  // Accessing chrome.runtime.id itself can throw synchronously once Chrome
  // invalidates an old content-script context, so keep it behind its own guard.
  function contextAlive() {
    try {
      return Boolean(chrome?.runtime?.id);
    } catch {
      return false;
    }
  }

  function stop() {
    detached = true;
    life.abort();
    if (catalogTimer) { clearTimeout(catalogTimer); catalogTimer = 0; }
    if (feedbackTimer) { clearTimeout(feedbackTimer); feedbackTimer = 0; }
    if (recordingTickTimer) { clearInterval(recordingTickTimer); recordingTickTimer = 0; }
    if (qcSearchTimer) { clearTimeout(qcSearchTimer); qcSearchTimer = 0; }
    qcOpen = false;
    qcBackdrop.hidden = true;
    disarm();
  }

  // After the extension is reloaded or updated, an older instance in the page
  // either gets superseded by the newly injected bar or stops cleanly here.
  let orphaned = false;
  function orphan() {
    if (orphaned) return;
    orphaned = true;
    stop();
    status = { reason: '扩展已更新或重新加载，请刷新 Luna 页面。' };
    feedback = '';
    paintRows();
    paintStatus();
  }

  const send = async message => {
    if (orphaned) return { reason: '扩展已更新或重新加载，请刷新 Luna 页面。' };
    if (!contextAlive()) {
      orphan();
      return { reason: '扩展已更新或重新加载，请刷新 Luna 页面。' };
    }
    try {
      return (await chrome.runtime.sendMessage(message)) || { reason: '扩展暂不可用。' };
    } catch (error) {
      const dead = !contextAlive() || /context invalidated/i.test(String(error?.message ?? error));
      if (dead) {
        orphan();
        return { reason: '扩展已更新或重新加载，请刷新 Luna 页面。' };
      }
      return { reason: '扩展暂不可用，请刷新 Luna 页面。' };
    }
  };


  function emptyFor() {
    if (search.value.trim()) return filtered.total ? '' : '没有匹配的命令。';
    if (catalog.total) return '';
    return status.hasSites === false
      ? '先在扩展设置里授权 JumpServer 站点。'
      : '当前站点没有显示的命令，点「命令库设置」添加。';
  }

  function paintStatus() {
    let level = 'ok';
    let text = '';
    if (feedback) { level = feedbackLevel; text = feedback; }
    else if (saving) { level = 'busy'; text = '正在保存终端输出…'; }
    else if (executing) { level = 'busy'; text = '正在提交…'; }
    else if (loading) { level = 'idle'; }
    else if (status.reason) { level = 'error'; text = status.reason; }
    else { level = 'idle'; text = emptyFor(); }
    if (notice.textContent !== text) notice.textContent = text;
    if (notice.dataset.level !== level) notice.dataset.level = level;
  }

  function disarm() {
    if (armedTimer) clearTimeout(armedTimer);
    armedTimer = 0;
    if (armed) armed.classList.remove('armed');
    armed = null;
  }

  function paintRows() {
    for (const row of rows) {
      const tooLong = status.textLimit > 0 && row.length > status.textLimit;
      row.button.disabled = executing || !status.target || tooLong;
      row.button.title = tooLong
        ? row.entry.command
        : row.entry.name + '\n' + row.entry.command;
      row.button.setAttribute('aria-description', tooLong
        ? '命令长度超过 KoKo 的粘贴限制。'
        : (row.entry.credential ? '包含' + row.entry.credential + '，需要点击两次确认' : ''));
    }
  }

  function render() {
    const scroll = groupArea.scrollTop;
    const fragment = document.createDocumentFragment();
    const filtering = Boolean(search.value.trim());
    rows = [];
    for (const group of filtered.groups) {
      const fold = !filtering && folded.has(group.id);
      const section = document.createElement('div');
      section.className = 'group';
      section.setAttribute('role', 'group');
      section.setAttribute('aria-label', group.name);
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'label';
      label.setAttribute('aria-expanded', String(!fold));
      label.title = filtering ? group.name : group.name + (fold ? '（点击展开）' : '（点击折叠）');
      label.append(group.name);
      if (fold) {
        const count = document.createElement('span');
        count.className = 'count';
        count.textContent = String(group.commands.length);
        label.append(count);
      }
      label.addEventListener('click', event => {
        if (!event.isTrusted || filtering) return;
        if (folded.has(group.id)) folded.delete(group.id);
        else folded.add(group.id);
        saveFolded();
        render();
        paintRows();
      });
      let first = true;
      for (const entry of group.commands) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.color = entry.color || 'default';
        button.textContent = entry.name;
        const danger = entry.credential;
        if (danger) {
          button.dataset.credential = danger;
          button.setAttribute('aria-description', '包含' + danger);
        }
        button.addEventListener('click', event => {
          if (!event.isTrusted || executing || !status.target || button.disabled) return;
          onClick(entry, button, danger);
        });
        // The label and its first button share one flex item so a wrap never
        // strands a group name at the end of a line.
        const cell = document.createElement('span');
        cell.className = first ? 'group-start' : 'command';
        if (first) cell.append(label);
        cell.append(button);
        cell.hidden = !first && fold;
        if (first && fold) button.hidden = true;
        section.append(cell);
        first = false;
        // A folded button leaves the accessibility tree and the tab order, so it
        // must also stay out of the rows that paintRows() enables.
        if (!fold) {
          rows.push({
            button,
            length: entry.inputLength || Array.from(entry.command).length + 1,
            entry,
          });
        }
      }
      fragment.append(section);
    }
    groupArea.replaceChildren(fragment);
    groupArea.scrollTop = scroll;
  }

  // Result flash on the button that was clicked. It is cosmetic only and goes
  // away by itself; a rebuilt button simply loses it.
  function flash(button, result) {
    button.dataset.result = result;
    setTimeout(() => { if (button.dataset.result === result) delete button.dataset.result; }, 900);
  }

  async function onClick(entry, button, danger) {
    // A shortcut that will paste a literal secret gets one confirming click
    // first; everything else submits immediately.
    if (danger && armed !== button) {
      disarm();
      armed = button;
      button.classList.add('armed');
      setFeedback('再点一次提交「' + entry.name + '」（' + danger + '）', 4000);
      paintStatus();
      armedTimer = setTimeout(() => { disarm(); setFeedback(''); paintStatus(); }, 4000);
      return;
    }
    disarm();
    executing = true;
    setFeedback('');
    paintStatus();
    paintRows();
    let result;
    try {
      result = await send({
        type: 'execute', id: entry.id, sourceId: entry.sourceId,
        revision: entry.revision, target: status.target,
      });
    } finally {
      executing = false;
    }
    if (detached) return;
    // Hold a refusal long enough to read; a success stays silent in the status
    // line and shows as a short flash on the button instead.
    setFeedback(result.reason || '', result.reason ? 2500 : 0);
    if (button.isConnected) flash(button, result.reason ? 'error' : 'ok');
    paintStatus();
    paintRows();
    setTimeout(sync, 120);
  }

  // Kept local so the bar stays import-free; the rules mirror catalog.js.
  function applyFilter() {
    const needle = search.value.trim().toLowerCase();
    if (!needle) {
      filtered = catalog;
      render();
      paintRows();
      paintStatus();
      return;
    }
    const groups = [];
    let total = 0;
    for (const group of catalog.groups) {
      const groupHit = String(group.name || '').toLowerCase().includes(needle);
      const commands = groupHit ? group.commands : group.commands.filter(entry =>
        entry.name.toLowerCase().includes(needle) ||
        entry.command.toLowerCase().includes(needle));
      if (!commands.length) continue;
      total += commands.length;
      groups.push({ id: group.id, name: group.name, commands });
    }
    filtered = { groups, total };
    render();
    paintRows();
    paintStatus();
  }

  async function sync() {
    if (detached) return;
    const next = await send({ type: 'status', knownRevision: revisionKey });
    if (detached) return;
    if (next.unauthorized || !/(^|\/)luna(?:\/|$)/.test(location.pathname)) {
      host.remove();
      return;
    }
    loading = false;
    if (next.catalog) {
      revisionKey = next.revisionKey;
      catalog = next.catalog;
      applyFilter();
    } else if (next.revisionKey !== undefined) {
      revisionKey = next.revisionKey;
    }
    const container = mountPoint();
    host.toggleAttribute('data-floating', !container);
    const parent = container || document.body;
    if (host.parentNode !== parent) parent.append(host);
    syncChromeColor();
    status = Object.assign({}, status, next);
    if (next.recording) recordingSettings = next.recording;
    paintRows();
    paintRecorder();
    paintStatus();
  }

  // Tear down any previous bar instance before attaching our own listeners, so
  // hot-reloading the extension swaps the bar in place without a page refresh.
  document.dispatchEvent(new CustomEvent('sshpad:supersede'));
  for (const stale of document.querySelectorAll('aside[data-sshpad]')) stale.remove();
  document.addEventListener('sshpad:supersede', () => {
    stop();
    host.remove();
  }, { signal: life.signal });

  function sendRecordingPort(payload) {
    return new Promise(resolve => {
      if (orphaned || !contextAlive()) {
        if (!orphaned) orphan();
        resolve({ ok: false, reason: '扩展已更新或重新加载，请刷新 Luna 页面。' });
        return;
      }
      let port;
      try {
        port = chrome.runtime.connect({ name: 'sshpad-recording' });
      } catch (error) {
        resolve({ ok: false, reason: error?.message || '无法连接扩展后台。' });
        return;
      }
      let settled = false;
      const formattedChunks = [];
      port.onMessage.addListener(msg => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'chunk' && typeof msg.data === 'string') {
          formattedChunks.push(msg.data);
          return;
        }
        if (msg.type === 'result') {
          settled = true;
          port.disconnect();
          resolve(payload.mode === 'format' ? { ...msg, content: formattedChunks.join('') } : msg);
        }
      });
      port.onDisconnect.addListener(() => {
        if (!settled) resolve({ ok: false, reason: '保存过程中连接中断。' });
      });

      port.postMessage({
        type: 'meta',
        label: payload.label,
        alreadyClean: Boolean(payload.alreadyClean),
        mode: payload.mode,
        stopReason: payload.stopReason ?? 'user',
        truncated: Boolean(payload.truncated),
      });
      const raw = String(payload.rawText ?? '');
      const CHUNK = 1024 * 1024;
      for (let i = 0; i < raw.length; i += CHUNK) {
        port.postMessage({ type: 'chunk', data: raw.slice(i, i + CHUNK) });
      }
      port.postMessage({ type: 'end' });
    });
  }

  async function writeDirectly(dirHandle, payload) {
    const formatted = await sendRecordingPort({ ...payload, mode: 'format' });
    if (!formatted.ok) throw new Error(formatted.reason || '格式化录制输出失败。');
    const fileHandle = await dirHandle.getFileHandle(formatted.filename, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(formatted.content);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => {});
      throw error;
    }
    return { savedTo: `${dirHandle.name}/${formatted.filename}`, filename: formatted.filename };
  }

  async function saveWithPicker({ pickerPromise, dataPromise, payload }) {
    saving = true;
    paintRecorder();
    paintStatus();
    let dirHandle = null;
    let pickerAborted = false;
    let pickerError = null;

    if (pickerPromise) {
      try {
        dirHandle = await pickerPromise;
      } catch (error) {
        if (error?.name === 'AbortError') pickerAborted = true;
        else pickerError = error;
      }
    }

    let captured = payload;
    if (!captured && dataPromise) {
      try {
        captured = await dataPromise;
      } catch (error) {
        saving = false;
        setFeedback(error?.message || '获取终端输出失败。', 3500, 'error');
        paintRecorder();
        paintStatus();
        return;
      }
    }

    if (!captured || !captured.ok) {
      saving = false;
      setFeedback(captured?.reason || '没有可保存的终端输出。', 3000, 'error');
      paintRecorder();
      paintStatus();
      return;
    }

    if (pickerAborted) {
      unsavedRecording = captured;
      saving = false;
      setFeedback('已取消选择目录，可点「保存」重新选择。', 4000, 'error');
      paintRecorder();
      paintStatus();
      return;
    }

    try {
      if (dirHandle) {
        const res = await writeDirectly(dirHandle, captured);
        unsavedRecording = null;
        setFeedback(`已保存到 ${res.savedTo}`, 4000, 'ok');
      } else if (pickerError) {
        // If native picker failed (e.g. non-secure context), fall back to save popup.
        const res = await sendRecordingPort({ ...captured, mode: 'popup' });
        if (!res.ok) throw new Error(res.reason || '保存失败。');
        unsavedRecording = null;
        setFeedback('请在新打开的保存页中选择保存目录。', 3500, 'ok');
      } else {
        const mode = recordingSettings.dirName ? 'auto' : 'popup';
        const res = await sendRecordingPort({ ...captured, mode });
        if (!res.ok) throw new Error(res.reason || '保存失败。');
        unsavedRecording = null;
        if (res.savedTo) setFeedback(`已保存到 ${res.savedTo}`, 4000, 'ok');
        else setFeedback('请在新打开的保存页中确认保存目录。', 3500, 'ok');
      }
    } catch (error) {
      unsavedRecording = captured;
      setFeedback(error?.message || '保存终端输出失败。', 4000, 'error');
    } finally {
      saving = false;
      paintRecorder();
      paintStatus();
    }
  }

  function awaitProbeMessage(assign, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        assign(null);
        reject(new Error('读取终端输出超时，请重试。'));
      }, timeoutMs);
      assign(value => {
        clearTimeout(timer);
        assign(null);
        resolve(value);
      });
    });
  }

  recordBtn.addEventListener('click', event => {
    if (!event.isTrusted || saving) return;
    if (!recordingState) {
      if (!status.target) return;
      unsavedRecording = null;
      window.postMessage({ tag: 'sshpad/record-start', target: status.target }, location.origin);
      return;
    }
    stopHandledManually = true;
    const dataPromise = awaitProbeMessage(fn => { pendingStopResolver = fn; });
    window.postMessage({ tag: 'sshpad/record-stop' }, location.origin);
    let pickerPromise = null;
    if (!recordingSettings.dirName && typeof window.showDirectoryPicker === 'function') {
      pickerPromise = window.showDirectoryPicker({ id: 'sshpad-recordings', mode: 'readwrite' });
    }
    saveWithPicker({ pickerPromise, dataPromise });
  });

  dumpBtn.addEventListener('click', event => {
    if (!event.isTrusted || saving || recordingState || !status.target) return;
    const dataPromise = awaitProbeMessage(fn => { pendingDumpResolver = fn; });
    window.postMessage({ tag: 'sshpad/record-dump', target: status.target }, location.origin);
    let pickerPromise = null;
    if (!recordingSettings.dirName && typeof window.showDirectoryPicker === 'function') {
      pickerPromise = window.showDirectoryPicker({ id: 'sshpad-recordings', mode: 'readwrite' });
    }
    saveWithPicker({ pickerPromise, dataPromise });
  });

  retrySaveBtn.addEventListener('click', event => {
    if (!event.isTrusted || saving || !unsavedRecording) return;
    let pickerPromise = null;
    if (!recordingSettings.dirName && typeof window.showDirectoryPicker === 'function') {
      pickerPromise = window.showDirectoryPicker({ id: 'sshpad-recordings', mode: 'readwrite' });
    }
    saveWithPicker({ pickerPromise, payload: unsavedRecording });
  });

  // ---- Quick Connect fuzzy search & palette -------------------------------
  // Mirrored from quick-connect.js so bar.js stays import-free.
  function qcScoreToken(token, text) {
    if (!token || !text) return 0;
    const hay = String(text).toLowerCase();
    const needle = String(token).toLowerCase();
    if (!hay || !needle) return 0;
    if (hay === needle) return 120;
    if (hay.startsWith(needle)) return 95;
    const idx = hay.indexOf(needle);
    if (idx !== -1) {
      if (idx > 0 && /[-_./:\s]/.test(hay[idx - 1])) return 80;
      return 65;
    }
    if (/^[0-9.:]+$/.test(needle) && /[.:]/.test(needle)) return 0;
    let qi = 0;
    let first = -1;
    let prev = -2;
    let consecutive = 0;
    for (let i = 0; i < hay.length && qi < needle.length; i++) {
      if (hay[i] !== needle[qi]) continue;
      if (first === -1) first = i;
      if (i === prev + 1) consecutive++;
      prev = i;
      qi++;
    }
    if (qi < needle.length) return 0;
    const span = prev - first + 1;
    const compactness = needle.length / Math.max(span, 1);
    const consecutiveBonus = Math.min(20, (consecutive / Math.max(needle.length - 1, 1)) * 20);
    const earlyBonus = Math.max(0, 10 - first * 0.5);
    return Math.min(55, Math.max(20, Math.round(20 + compactness * 15 + consecutiveBonus + earlyBonus)));
  }

  function prepareQcAssets(list) {
    if (!Array.isArray(list)) return [];
    return list.map(asset => ({
      ...asset,
      _name: String(asset.name || '').toLowerCase(),
      _addr: String(asset.address || '').toLowerCase(),
      _nodes: Array.isArray(asset.nodes) ? asset.nodes.join(' ').toLowerCase() : '',
      _comment: String(asset.comment || '').toLowerCase(),
      _platform: String(asset.platform || asset.typeLabel || '').toLowerCase(),
    }));
  }

  function qcScoreAsset(asset, query, recentRankMap) {
    if (!asset) return 0;
    const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const recentRank = recentRankMap.get(asset.id);
    if (!tokens.length) {
      if (recentRank !== undefined) return 1000 - recentRank;
      return asset.isActive === false ? 1 : 10;
    }
    const fields = [
      [asset._name ?? asset.name, 1.4],
      [asset._addr ?? asset.address, 1.3],
      [asset._nodes ?? (Array.isArray(asset.nodes) ? asset.nodes.join(' ') : ''), 0.9],
      [asset._comment ?? asset.comment, 0.8],
      [asset._platform ?? (asset.platform || asset.typeLabel || ''), 0.6],
    ];
    let total = 0;
    for (const token of tokens) {
      let best = 0;
      for (const [value, weight] of fields) {
        if (!value) continue;
        const score = qcScoreToken(token, value) * weight;
        if (score > best) best = score;
      }
      if (best <= 0) return 0;
      total += best;
    }
    if (recentRank !== undefined) total += 15;
    if (asset.isActive === false) total = Math.max(1, total - 40);
    return total;
  }

  function qcFilterAssets(assets, query, limit = 50) {
    const recentRankMap = new Map();
    recentAssets.forEach((id, index) => {
      if (id && !recentRankMap.has(id)) recentRankMap.set(id, index);
    });
    const scored = [];
    for (const asset of assets || []) {
      const score = qcScoreAsset(asset, query, recentRankMap);
      if (score <= 0) continue;
      const rank = recentRankMap.get(asset.id);
      scored.push({ asset, score, rank: rank === undefined ? Number.MAX_SAFE_INTEGER : rank });
    }
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return String(a.asset.name || '').localeCompare(String(b.asset.name || ''));
    });
    return scored.slice(0, limit).map(item => item.asset);
  }

  function qcMatchOpenTab(asset) {
    if (!asset || !qcOpenTabs.length) return null;
    const target = String(asset.name || '').replace(/\s+/g, ' ').trim();
    if (!target) return null;
    for (const tab of qcOpenTabs) {
      const label = String(tab?.label || '').replace(/\s+/g, ' ').trim();
      if (label && label === target) return tab;
    }
    return null;
  }

  function qcMergedPool() {
    const trimmed = qcInput.value.trim();
    if (!trimmed || !qcPartial || !qcSearchAssets.length) return qcAssets;
    const seen = new Set();
    const merged = [];
    for (const item of [...qcAssets, ...qcSearchAssets]) {
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    return merged;
  }

  function setQcSelectedIndex(nextIndex) {
    if (!qcFiltered.length) return;
    const bounded = ((nextIndex % qcFiltered.length) + qcFiltered.length) % qcFiltered.length;
    if (bounded === qcSelectedIndex) return;
    const prevEl = qcList.children[qcSelectedIndex];
    if (prevEl?.classList?.contains('qc-item')) prevEl.setAttribute('aria-selected', 'false');
    qcSelectedIndex = bounded;
    const nextEl = qcList.children[qcSelectedIndex];
    if (nextEl?.classList?.contains('qc-item')) {
      nextEl.setAttribute('aria-selected', 'true');
      if (typeof nextEl.scrollIntoView === 'function') nextEl.scrollIntoView({ block: 'nearest' });
    }
  }

  function renderQuickConnect() {
    if (!qcOpen) return;
    const query = qcInput.value;
    const trimmed = query.trim();
    const recentSet = new Set(recentAssets);
    qcFiltered = qcFilterAssets(qcMergedPool(), query, 50);
    if (qcSelectedIndex >= qcFiltered.length) qcSelectedIndex = Math.max(0, qcFiltered.length - 1);
    if (qcSelectedIndex < 0) qcSelectedIndex = 0;

    qcCount.className = qcError && qcFiltered.length ? 'qc-foot-warn' : '';
    if (qcError && qcFiltered.length) {
      qcCount.textContent = qcError;
    } else if (qcTotal > 0) {
      qcCount.textContent = `显示 ${qcFiltered.length} / ${qcTotal} 台` + (qcLoading ? '（加载中…）' : '');
    } else {
      qcCount.textContent = qcLoading ? '加载中…' : '0 台资产';
    }

    const openMatches = qcFiltered.map(asset => qcMatchOpenTab(asset));
    const fingerprint = JSON.stringify([
      trimmed,
      qcLoading && !qcFiltered.length,
      qcError && !qcFiltered.length ? qcError : '',
      qcFiltered.map(asset => [asset.id, asset.isActive !== false]),
      openMatches.map(tab => tab?.tabId || ''),
      trimmed ? [] : recentAssets,
    ]);
    if (fingerprint === qcLastRenderFingerprint) return;
    qcLastRenderFingerprint = fingerprint;

    if (qcError && !qcFiltered.length) {
      const err = document.createElement('div');
      err.className = 'qc-error';
      err.textContent = qcError;
      qcList.replaceChildren(err);
    } else if (qcLoading && !qcFiltered.length) {
      const empty = document.createElement('div');
      empty.className = 'qc-empty';
      empty.textContent = '正在加载有权限的终端资产…';
      qcList.replaceChildren(empty);
    } else if (!qcFiltered.length) {
      const empty = document.createElement('div');
      empty.className = 'qc-empty';
      empty.textContent = trimmed ? '没有匹配的终端资产。' : '当前组织下没有可连接的资产。';
      qcList.replaceChildren(empty);
    } else {
      const frag = document.createDocumentFragment();
      qcFiltered.forEach((asset, index) => {
        const item = document.createElement('div');
        item.className = 'qc-item';
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', index === qcSelectedIndex ? 'true' : 'false');
        if (asset.isActive === false) item.dataset.disabled = 'true';

        const main = document.createElement('div');
        main.className = 'qc-main';
        const row = document.createElement('div');
        row.className = 'qc-row';
        const name = document.createElement('span');
        name.className = 'qc-name';
        name.textContent = asset.name || asset.address || asset.id;
        row.append(name);
        if (asset.address && asset.address !== asset.name) {
          const addr = document.createElement('span');
          addr.className = 'qc-addr';
          addr.textContent = asset.address;
          row.append(addr);
        }
        main.append(row);

        const subParts = [];
        if (Array.isArray(asset.nodes) && asset.nodes.length) subParts.push(asset.nodes.join(' / '));
        if (asset.platform || asset.typeLabel) subParts.push(asset.platform || asset.typeLabel);
        if (asset.comment) subParts.push(asset.comment);
        if (subParts.length) {
          const sub = document.createElement('div');
          sub.className = 'qc-sub';
          sub.textContent = subParts.join(' · ');
          main.append(sub);
        }

        const tags = document.createElement('div');
        tags.className = 'qc-tags';
        if (!trimmed && recentSet.has(asset.id)) {
          const badge = document.createElement('span');
          badge.className = 'qc-badge';
          badge.dataset.kind = 'recent';
          badge.textContent = '最近';
          tags.append(badge);
        }
        if (asset.isActive === false) {
          const badge = document.createElement('span');
          badge.className = 'qc-badge';
          badge.dataset.kind = 'disabled';
          badge.textContent = '已禁用';
          tags.append(badge);
        }
        const openTab = openMatches[index];
        if (openTab) {
          const sw = document.createElement('button');
          sw.type = 'button';
          sw.className = 'qc-switch';
          sw.textContent = '切换';
          sw.setAttribute('aria-label', `切换到已打开的 ${asset.name || openTab.label}`);
          sw.addEventListener('click', event => {
            event.stopPropagation();
            if (!event.isTrusted) return;
            window.postMessage({ tag: 'sshpad/tab-activate', tabId: openTab.tabId }, location.origin);
            closeQuickConnect(false);
          });
          tags.append(sw);
        }

        item.addEventListener('click', event => {
          if (!event.isTrusted) return;
          qcSelectedIndex = index;
          connectQuickAsset(asset);
        });
        item.append(main, tags);
        frag.append(item);
      });
      qcList.replaceChildren(frag);
      const selectedEl = qcList.children[qcSelectedIndex];
      if (selectedEl && typeof selectedEl.scrollIntoView === 'function') {
        selectedEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function requestAssets({ force = false, search = '', render = true } = {}) {
    qcLoading = force || Boolean(search) || qcAssets.length === 0;
    qcRequestSeq += 1;
    const requestId = qcRequestSeq;
    if (search) qcPendingSearchRequestId = requestId;
    else qcPendingListRequestId = requestId;
    if (render) renderQuickConnect();
    window.postMessage({ tag: 'sshpad/assets-load', force, search, requestId }, location.origin);
  }

  function connectQuickAsset(asset) {
    if (!asset) return;
    if (asset.isActive === false) {
      qcError = `资产「${asset.name || asset.address}」已禁用，无法连接。`;
      setFeedback(qcError, 3000, 'error');
      paintStatus();
      renderQuickConnect();
      return;
    }
    qcError = '';
    window.postMessage({ tag: 'sshpad/asset-connect', asset }, location.origin);
  }

  function openQuickConnect() {
    if (detached || orphaned) return;
    qcOpen = true;
    qcError = '';
    qcSelectedIndex = 0;
    qcSearchAssets = [];
    qcLastRenderFingerprint = '';
    qcLoading = qcAssets.length === 0;
    qcBackdrop.hidden = false;
    qcInput.value = '';
    renderQuickConnect();
    qcInput.focus();
    qcInput.select();
    requestAssets({ force: false, render: false });
  }

  function closeQuickConnect(restoreFocus = true, fromShortcut = false) {
    if (!qcOpen) return;
    qcOpen = false;
    qcBackdrop.hidden = true;
    if (qcSearchTimer) { clearTimeout(qcSearchTimer); qcSearchTimer = 0; }
    window.postMessage({ tag: 'sshpad/assets-cancel' }, location.origin);
    if (!fromShortcut) {
      lastShortcutAt = 0;
      lastShortcutSource = '';
    }
    if (restoreFocus) window.postMessage({ tag: 'sshpad/focus-terminal' }, location.origin);
  }

  function toggleQuickConnect(source = 'button') {
    if (source !== 'button') {
      const now = Date.now();
      if (now - lastShortcutAt < 150 && lastShortcutSource !== source) return;
      lastShortcutAt = now;
      lastShortcutSource = source;
    } else {
      lastShortcutAt = 0;
      lastShortcutSource = '';
    }
    if (qcOpen) closeQuickConnect(true, source !== 'button');
    else openQuickConnect();
  }

  connectBtn.addEventListener('click', event => {
    if (event.isTrusted) toggleQuickConnect('button');
  });
  qcRefreshBtn.addEventListener('click', event => {
    if (!event.isTrusted) return;
    qcError = '';
    qcSearchAssets = [];
    requestAssets({ force: true });
    qcInput.focus();
  });
  qcBackdrop.addEventListener('click', event => {
    if (event.isTrusted && event.target === qcBackdrop) closeQuickConnect(true);
  });
  qcInput.addEventListener('input', () => {
    qcSelectedIndex = 0;
    qcError = '';
    renderQuickConnect();
    if (qcSearchTimer) { clearTimeout(qcSearchTimer); qcSearchTimer = 0; }
    const trimmed = qcInput.value.trim();
    if (qcPartial && trimmed) {
      qcSearchTimer = setTimeout(() => {
        qcSearchTimer = 0;
        requestAssets({ search: trimmed });
      }, 180);
    } else if (qcPartial) {
      if (qcPendingSearchRequestId) {
        qcPendingSearchRequestId = 0;
        qcLoading = false;
        window.postMessage({ tag: 'sshpad/assets-cancel' }, location.origin);
        renderQuickConnect();
      }
    }
  });
  qcInput.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeQuickConnect(true);
      return;
    }
    if (event.key === 'ArrowDown' || (event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'n')) {
      event.preventDefault();
      setQcSelectedIndex(qcSelectedIndex + 1);
      return;
    }
    if (event.key === 'ArrowUp' || (event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'p')) {
      event.preventDefault();
      setQcSelectedIndex(qcSelectedIndex - 1);
      return;
    }
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      if (!qcFiltered.length) return;
      connectQuickAsset(qcFiltered[qcSelectedIndex]);
    }
  });

  // The MAIN-world probe posts state straight from the page, so the bar reacts
  // without asking the worker anything. Sending still goes through the worker.
  addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const tag = event.data && event.data.tag;
    if (tag === 'sshpad/record-state') {
      const next = event.data;
      recordingState = next.active ? {
        id: next.id,
        label: next.label || 'terminal',
        startedAt: next.startedAt || Date.now(),
        bytes: next.bytes || 0,
      } : null;
      syncRecordTick();
      paintRecorder();
      return;
    }
    if (tag === 'sshpad/record-error') {
      setFeedback(event.data.reason || '无法开始录制。', 3000, 'error');
      paintStatus();
      return;
    }
    if (tag === 'sshpad/record-done') {
      const payload = {
        ok: true,
        rawText: event.data.rawText ?? '',
        label: event.data.label || 'terminal',
        alreadyClean: false,
        stopReason: event.data.reason || 'user',
        truncated: Boolean(event.data.truncated),
      };
      if (pendingStopResolver) {
        pendingStopResolver(payload);
        stopHandledManually = false;
      } else if (stopHandledManually) {
        stopHandledManually = false;
      } else {
        // Auto-stop (SSH disconnect or 50MB cap): open save popup or write fixed dir.
        saveWithPicker({ payload });
      }
      return;
    }
    if (tag === 'sshpad/record-dump-result') {
      const payload = event.data.ok ? {
        ok: true,
        rawText: event.data.text ?? '',
        label: event.data.label || 'terminal',
        alreadyClean: true,
        stopReason: 'dump',
        truncated: false,
      } : { ok: false, reason: event.data.reason || '导出缓冲失败。' };
      if (pendingDumpResolver) pendingDumpResolver(payload);
      return;
    }
    if (tag === 'sshpad/quick-connect-toggle') {
      toggleQuickConnect('frame');
      return;
    }
    if (tag === 'sshpad/assets-result') {
      const data = event.data;
      if (data.mode === 'search') {
        if (data.requestId !== qcPendingSearchRequestId) return;
        qcLoading = false;
        if (data.ok) {
          qcSearchAssets = prepareQcAssets(data.assets);
          if (Array.isArray(data.openTabs)) qcOpenTabs = data.openTabs;
          qcError = '';
        } else {
          qcError = data.reason || '搜索资产失败。';
        }
        renderQuickConnect();
        return;
      }
      if (data.requestId && data.requestId !== qcPendingListRequestId) return;
      qcLoading = false;
      if (data.ok) {
        qcAssets = prepareQcAssets(data.assets);
        qcTotal = Number.isFinite(data.total) ? data.total : qcAssets.length;
        qcPartial = Boolean(data.partial);
        qcOpenTabs = Array.isArray(data.openTabs) ? data.openTabs : [];
        qcError = '';
      } else {
        qcError = data.reason || '读取资产列表失败。';
      }
      renderQuickConnect();
      return;
    }
    if (tag === 'sshpad/asset-connect-result') {
      if (event.data?.ok) {
        rememberRecentAsset(event.data.assetId);
        closeQuickConnect(false);
        setFeedback(`已发起连接：${event.data.name || event.data.assetId}`, 2500, 'ok');
        paintStatus();
      } else {
        qcError = event.data?.reason || '连接失败。';
        setFeedback(qcError, 3500, 'error');
        paintStatus();
        renderQuickConnect();
      }
      return;
    }
    if (tag === 'sshpad/tab-activate-result') {
      if (!event.data?.ok && event.data?.reason) {
        setFeedback(event.data.reason, 3000, 'error');
        paintStatus();
      }
      return;
    }
    if (tag !== 'sshpad/state') return;
    const state = event.data && event.data.state;
    if (!state || detached) return;
    loading = false;
    const next = {
      target: state.target,
      textLimit: state.textLimit,
      reason: state.ok ? '' : state.reason,
    };
    const revisionKeyBefore = status.revisionKey;
    status = Object.assign({}, status, next, { revisionKey: revisionKeyBefore });
    paintRows();
    paintRecorder();
    paintStatus();
    // A terminal appearing or disappearing can change which commands apply.
    if (catalogTimer) return;
    catalogTimer = setTimeout(() => { catalogTimer = 0; sync(); }, 300);
  }, { signal: life.signal });

  // The worker pushes a new catalogue whenever settings or permissions change,
  // so no tab has to poll for it.
  if (contextAlive()) {
    chrome.runtime.onMessage.addListener((message, sender, respond) => {
      if (detached) return;
      try {
        if (sender?.id !== chrome.runtime?.id || !message || typeof message !== 'object') return;
      } catch {
        orphan();
        return;
      }
      // A removed site or revoked permission detaches the page immediately
      // instead of waiting for the next user interaction.
      if (message.type === 'detach') {
        stop();
        host.remove();
        return;
      }
      if (message.type === 'toggle-quick-connect') {
        toggleQuickConnect('command');
        respond?.({});
        return;
      }
      if (message.type !== 'catalog') return;
      loading = false;
      if (message.hasSites !== undefined) status.hasSites = message.hasSites;
      if (message.recording) {
        recordingSettings = message.recording;
        paintRecorder();
      }
      if (message.catalog) {
        revisionKey = message.revisionKey;
        status.revisionKey = message.revisionKey;
        catalog = message.catalog;
        applyFilter();
      }
      respond?.({});
    });
  }

  search.addEventListener('input', applyFilter);
  search.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    closeSearch();
    search.blur();
  });
  search.addEventListener('blur', () => {
    // Collapse back to the icon once the user leaves an empty field.
    if (!search.value.trim()) closeSearch();
  });

  settings.addEventListener('click', event => {
    if (event.isTrusted) send({ type: 'open-options' });
  });

  // "Alt+K" opens/closes Quick Connect; "/" opens the command filter when not
  // typing into a field or the Quick Connect modal.
  addEventListener('keydown', event => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.code === 'KeyK') {
      event.preventDefault();
      event.stopPropagation();
      toggleQuickConnect('page');
      return;
    }
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (qcOpen) return;
    const active = shadow.activeElement || document.activeElement;
    if (active && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))) return;
    event.preventDefault();
    openSearch();
    search.select();
  }, { capture: true, signal: life.signal });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) window.postMessage({ tag: 'sshpad/sample' }, location.origin);
  }, { signal: life.signal });

  if (/(^|\/)luna(?:\/|$)/.test(location.pathname)) {
    if (!document.documentElement.hasAttribute('data-sshpad-layout')) {
      document.documentElement.setAttribute('data-sshpad-layout', '');
      const layout = new CSSStyleSheet();
      // Let the terminal shrink so the bar never overlaps it.
      layout.replaceSync(':has(> [data-sshpad]) > .content-windows { min-height: 0; }');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, layout];
    }
    window.postMessage({ tag: 'sshpad/sample' }, location.origin);
    window.postMessage({ tag: 'sshpad/record-query' }, location.origin);
    sync();
    setTimeout(sync, 300);
  }
})();
