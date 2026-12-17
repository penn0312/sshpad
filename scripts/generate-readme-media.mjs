// Generates crisp screenshots and smooth variable-frame-rate demo GIFs for README.md.
// Runs against the real unpacked extension in Chromium with local Luna/KoKo demo fixtures.
// Usage: node scripts/generate-readme-media.mjs
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';

const root = new URL('../', import.meta.url).pathname;
const outDir = join(root, 'docs/images');
const fixtureHtml = await readFile(join(root, 'tests/luna-fixture.html'), 'utf8');
const kokoHtml = await readFile(join(root, 'tests/koko-fixture.html'), 'utf8');

const DEMO_ASSETS = [
  {
    id: 'asset-prod-db',
    name: 'prod-db-01',
    address: '10.24.8.20',
    platform: { name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ name: 'Production / MySQL' }],
    comment: '核心支付主库 MySQL 8.0',
    is_active: true,
    connectivity: { value: 'ok' },
  },
  {
    id: 'asset-staging-api',
    name: 'staging-api-01',
    address: '10.26.3.18',
    platform: { name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ name: 'Staging / API' }],
    comment: '预发环境网关节点',
    is_active: true,
    connectivity: { value: 'ok' },
  },
  {
    id: 'asset-dev-app',
    name: 'dev-app-01',
    address: '10.30.1.42',
    platform: { name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ name: 'Dev / App' }],
    comment: '开发联调应用机',
    is_active: true,
    connectivity: { value: 'ok' },
  },
  {
    id: 'asset-prod-redis',
    name: 'prod-redis-01',
    address: '10.24.8.31',
    platform: { name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ name: 'Production / Cache' }],
    comment: '订单缓存主集群',
    is_active: true,
    connectivity: { value: 'ok' },
  },
  {
    id: 'asset-prod-app',
    name: 'prod-app-01',
    address: '10.24.8.12',
    platform: { name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ name: 'Production / Core' }],
    comment: '核心业务主节点',
    is_active: true,
    connectivity: { value: 'ok' },
  },
  {
    id: 'asset-ops-mon',
    name: 'ops-monitor-01',
    address: '10.20.1.50',
    platform: { name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ name: 'Infra / Observability' }],
    comment: 'Prometheus + Grafana',
    is_active: true,
    connectivity: { value: 'ok' },
  },
];

// Polished Luna chrome + 3 demo tabs (prod / staging / dev) + optional animated pointer overlay.
const lunaOverlay = `
<style>
  html, body {
    height: 100%; margin: 0; background: #14161a; color: #c8cdd6;
    font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
    overflow: hidden;
  }
  .tab-bar {
    background: #1b1e24; border-bottom: 1px solid #2b303a; height: 36px;
    display: flex; align-items: flex-end; padding: 0 12px; gap: 4px;
  }
  .tabs ul { gap: 4px; }
  .tabs li { list-style: none; }
  .tabs li button {
    background: transparent; color: #8b94a3; border: 1px solid transparent; border-bottom: none;
    border-radius: 6px 6px 0 0; padding: 6px 14px; font-size: 12px; cursor: pointer;
  }
  .tabs li.active button {
    background: #0f1115; color: #e6ebf2; border-color: #2b303a; font-weight: 500;
  }
  #winContainer { height: calc(100vh - 36px) !important; background: #0f1115; }
  .content-windows { display: flex; flex: 1; min-height: 0; position: relative; }
  elements-content-window { display: none; flex: 1; min-height: 0; }
  elements-content-window:has(> .window.active) { display: flex; }
  .window.active { display: flex; flex: 1; min-height: 0; }
  .view, .sub-view, elements-connector-koko, elements-iframe { display: flex; flex: 1; min-height: 0; }
  iframe { border: none; width: 100%; height: 100%; flex: 1; }
  .content-footer { display: none; }

  #demo-pointer {
    position: fixed; left: -60px; top: -60px; z-index: 2147483647;
    pointer-events: none; width: 22px; height: 22px; transform: translate(-2px, -2px);
    transition: left .18s ease-out, top .18s ease-out;
  }
  #demo-pointer[hidden] { display: none; }
  #demo-ripple {
    position: fixed; left: -60px; top: -60px; z-index: 2147483646;
    pointer-events: none; width: 28px; height: 28px; margin: -14px 0 0 -14px;
    border-radius: 50%; border: 2px solid #6aa4ee; background: rgb(106 164 238 / .24);
    opacity: 0; transform: scale(.55); transition: opacity .16s, transform .16s;
  }
  #demo-ripple.on { opacity: 1; transform: scale(1.15); }
</style>
<svg id="demo-pointer" hidden viewBox="0 0 24 24" aria-hidden="true">
  <path d="M4 2.5L4 19l4.2-4.2 3 6.2 2.4-1.1-3-6.1 5.7-.3L4 2.5z" fill="#ffffff" stroke="#0d1117" stroke-width="1.6" stroke-linejoin="round"/>
</svg>
<div id="demo-ripple" aria-hidden="true"></div>
<script>
  window.addEventListener('DOMContentLoaded', () => {
    const windows = document.querySelector('.content-windows');
    const tabs = document.querySelector('.tabs ul');

    const btnA = document.querySelector('#View_A button');
    const btnB = document.querySelector('#View_B button');
    if (btnA) btnA.textContent = 'prod-db-01';
    if (btnB) btnB.textContent = 'staging-api-01';

    // Add a 3rd tab (dev-app-01) so demos can showcase red / amber / green env colors.
    const tabC = document.createElement('elements-content-tab');
    tabC.innerHTML = '<li id="View_C"><button type="button">dev-app-01</button></li>';
    const winC = document.createElement('elements-content-window');
    winC.innerHTML = '<div class="window" id="window-C"><div class="view">' +
      '<div class="sub-view"><elements-connector-koko><elements-iframe>' +
      '<iframe id="ko-C" src="/koko/connect/?fixture=C"></iframe>' +
      '</elements-iframe></elements-connector-koko></div></div></div>';
    tabs.append(tabC);
    windows.append(winC);
    tabC.querySelector('button').addEventListener('click', () => window.activate('C'));
    window.activate('A');

    window.demoMovePointer = (x, y) => {
      const p = document.getElementById('demo-pointer');
      p.hidden = false;
      p.style.left = x + 'px';
      p.style.top = y + 'px';
    };
    window.demoHidePointer = () => {
      document.getElementById('demo-pointer').hidden = true;
      document.getElementById('demo-ripple').classList.remove('on');
    };
    window.demoRipple = (x, y, on) => {
      const r = document.getElementById('demo-ripple');
      r.style.left = x + 'px';
      r.style.top = y + 'px';
      r.classList.toggle('on', Boolean(on));
    };
  });
</script>
`;

// Realistic interactive terminal simulator inside KoKo iframe: echoes submitted CMD
// commands with formatted output AND feeds terminal.write() so recording captures real bytes.
const kokoOverlay = `
<style>
  html, body {
    margin: 0; height: 100%; background: #0f1115; color: #d8dee9;
    font: 13.5px/1.6 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    overflow: hidden;
  }
  #terminal-input { position: absolute; opacity: 0; pointer-events: none; }
  .mock-term { padding: 14px 18px; white-space: pre; }
  .muted { color: #6e7a8c; }
  .green { color: #8fbcbb; }
  .accent { color: #88c0d0; }
  .ok { color: #a3be8c; }
  .warn { color: #ebcb8b; }
  .cursor { display: inline-block; width: 7px; height: 14px; background: #d8dee9; vertical-align: -2px; margin-left: 2px; }
</style>
<div class="mock-term" id="mock-term"></div>
<script>
  (() => {
    const id = new URLSearchParams(location.search).get('fixture') || 'A';
    const profiles = {
      A: { user: 'ops', host: 'prod-db-01', path: '/var/lib/mysql', banner: 'Ubuntu 24.04.1 LTS · 10.24.8.20 (MySQL 8.0 Primary)' },
      B: { user: 'ops', host: 'staging-api-01', path: '/opt/gateway', banner: 'Ubuntu 24.04.1 LTS · 10.26.3.18 (Staging Gateway)' },
      C: { user: 'dev', host: 'dev-app-01', path: '/srv/app', banner: 'Ubuntu 24.04.1 LTS · 10.30.1.42 (Dev App Sandbox)' },
    };
    const p = profiles[id] || profiles.A;
    const termEl = document.getElementById('mock-term');
    const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const promptHtml = () => '<span class="green">' + p.user + '@' + p.host + '</span>:<span class="accent">' + p.path + '</span>$ ';

    const entries = [
      '<span class="muted">Last login: Thu Dec 17 10:15:10 2026 from 10.24.0.5</span>',
      '<span class="muted">JumpServer Luna SSH · ' + p.banner + '</span>',
      '',
    ];

    if (id === 'B') {
      entries.push(promptHtml() + 'nginx -t');
      entries.push('<span class="ok">nginx: the configuration file /etc/nginx/nginx.conf syntax is ok</span>');
      entries.push('<span class="ok">nginx: configuration file /etc/nginx/nginx.conf test is successful</span>');
      entries.push('');
    } else if (id === 'C') {
      entries.push(promptHtml() + 'git status -sb');
      entries.push('<span class="ok">## feat/order-cache...origin/feat/order-cache</span>');
      entries.push('');
    }

    function render() {
      const visible = entries.slice(-17);
      termEl.innerHTML = visible.join('\\n') + (visible.length ? '\\n' : '') + promptHtml() + '<span class="cursor"></span>';
    }
    render();

    function responseFor(cmd) {
      const c = cmd.trim();
      if (c.startsWith('df')) {
        return [
          'Filesystem      Size  Used Avail Use% Mounted on',
          '/dev/nvme0n1p1  200G   84G  116G  42% /',
          '/dev/nvme1n1    500G  218G  282G  44% /var/lib/mysql',
        ];
      }
      if (c.includes('uptime')) {
        return [
          ' 11:20:04 up 68 days,  4:12,  1 user,  load average: 0.36, 0.42, 0.39',
          p.user,
        ];
      }
      if (c.includes('PROCESSLIST')) {
        return [
          '+-----+------+------------+------+---------+------+----------+------------------+',
          '| Id  | User | Host       | db   | Command | Time | State    | Info             |',
          '+-----+------+------------+------+---------+------+----------+------------------+',
          '| 108 | app  | 10.24.8.12 | shop | Query   |    2 | Sending  | SELECT * FROM .. |',
          '| 114 | app  | 10.24.8.13 | shop | Sleep   |    5 |          | NULL             |',
          '+-----+------+------------+------+---------+------+----------+------------------+',
        ];
      }
      if (c.includes('MYSQL_PWD') || c.startsWith('mysql ')) {
        return [
          'Welcome to the MySQL monitor.  Server version: 8.0.39 MySQL Community Server',
          '<span class="ok">mysql&gt;</span> Connected to primary (shop)',
        ];
      }
      return ['<span class="ok">[ok]</span> executed: ' + esc(c)];
    }

    window.addEventListener('message', event => {
      if (event.source !== parent || event.origin !== location.origin) return;
      if (event.data?.name !== 'CMD') return;
      const cmd = String(event.data.data || '').replace(/[\\r\\n]+$/g, '');
      const outLines = responseFor(cmd);
      entries.push(promptHtml() + esc(cmd));
      for (const line of outLines) entries.push(line);
      entries.push('');
      render();

      // Emit plain text into terminal.write so live recording captures real bytes.
      const plain = '$ ' + cmd + '\\r\\n' + outLines.map(l => l.replace(/<[^>]+>/g, '')).join('\\r\\n') + '\\r\\n';
      window.state?.connection?.terminal?.write?.(plain);
    });
  })();
</script>
`;

async function encodeGif(frames, outputPath, workDir) {
  const concatLines = ['ffconcat version 1.0'];
  for (const frame of frames) {
    concatLines.push(`file '${frame.path}'`);
    concatLines.push(`duration ${(frame.ms / 1000).toFixed(3)}`);
  }
  // Repeat last file so ffmpeg honors the last frame's duration.
  concatLines.push(`file '${frames.at(-1).path}'`);
  const listPath = join(workDir, 'frames.txt');
  const palettePath = join(workDir, 'palette.png');
  await writeFile(listPath, concatLines.join('\n') + '\n');

  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', listPath,
    '-vf', 'palettegen=max_colors=128:stats_mode=diff',
    palettePath,
  ]);
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', listPath,
    '-i', palettePath,
    '-fps_mode', 'vfr',
    '-lavfi', 'paletteuse=dither=bayer:bayer_scale=2:diff_mode=rectangle',
    '-loop', '0',
    outputPath,
  ]);
}

function createRecorder(page, dir) {
  const frames = [];
  let seq = 0;
  return {
    async snap(ms = 400) {
      const path = join(dir, `f-${String(seq++).padStart(4, '0')}.png`);
      await page.screenshot({ path });
      frames.push({ path, ms });
    },
    async moveAndClick(locator, { holdBefore = 180, holdAfter = 550 } = {}) {
      const box = await locator.boundingBox();
      if (!box) throw new Error('Target locator has no bounding box');
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      await page.evaluate(({ x, y }) => window.demoMovePointer(x, y), { x, y });
      await wait(220);
      await this.snap(holdBefore);
      await page.evaluate(({ x, y }) => window.demoRipple(x, y, true), { x, y });
      await this.snap(120);
      await locator.click();
      await wait(120);
      await page.evaluate(({ x, y }) => window.demoRipple(x, y, false), { x, y });
      await wait(120);
      await this.snap(holdAfter);
    },
    async typeSlow(locator, text, { stepMs = 110, endHold = 600 } = {}) {
      for (const ch of text) {
        await locator.pressSequentially(ch, { delay: 0 });
        await wait(45);
        await this.snap(stepMs);
      }
      await this.snap(endHold);
    },
    frames,
  };
}

const server = createServer((req, res) => {
  if (req.url.startsWith('/api/v1/perms/users/self/assets/')) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ count: DEMO_ASSETS.length, results: DEMO_ASSETS }));
    return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(req.url.startsWith('/koko/connect/') ? kokoHtml + kokoOverlay : fixtureHtml + lunaOverlay);
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const scratch = await mkdtemp(join(tmpdir(), 'sshpad-media-'));

try {
  await mkdir(outDir, { recursive: true });
  const extDir = join(scratch, 'extension');
  await cp(join(root, 'extension'), extDir, { recursive: true });
  const manifestPath = join(extDir, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = ['http://127.0.0.1/*'];
  await writeFile(manifestPath, JSON.stringify(manifest));

  const ctx = await chromium.launchPersistentContext(join(scratch, 'profile'), {
    channel: 'chromium',
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging'],
    colorScheme: 'dark',
    viewport: { width: 1000, height: 620 },
  });

  const cdp = await ctx.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: extDir });
  const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');

  const options = await ctx.newPage();
  await options.setViewportSize({ width: 1120, height: 780 });
  await options.goto(`chrome-extension://${id}/options.html`);
  await options.locator('#origin').fill(origin);
  await options.getByRole('button', { name: '添加或授权站点', exact: true }).click();
  await options.getByText(origin, { exact: true }).waitFor();

  // Seed rich demo command library + OPFS fixed directory for live recording demo.
  await worker.evaluate(async () => {
    const mk = (id, name, command, color) => {
      const entry = { id, name, command };
      if (color) entry.color = color;
      return entry;
    };
    const library = {
      version: 1,
      sourceId: 'ops',
      groups: [
        {
          id: 'mysql',
          name: 'MySQL',
          commands: [
            mk('m1', '主库连接', 'MYSQL_PWD=demoSecret99 mysql -h10.24.8.20 -uops -A shop', 'red'),
            mk('m2', '慢查询状态', 'mysql -e "SHOW PROCESSLIST;"', 'blue'),
          ],
        },
        {
          id: 'deploy',
          name: '发布运维',
          commands: [
            mk('d1', '拉取代码', 'cd /opt/app && git pull'),
            mk('d2', '重启服务', 'systemctl restart app', 'amber'),
            mk('d3', '实时日志', 'tail -f /var/log/app/current.log'),
          ],
        },
        {
          id: 'diag',
          name: '系统诊断',
          commands: [
            mk('x1', '磁盘占用', 'df -h', 'green'),
            mk('x2', '系统负载', 'uptime && whoami', 'purple'),
          ],
        },
      ],
    };
    await chrome.storage.local.set({
      libraries: { ops: { library, revision: 'r1', edits: {}, colors: {}, groupNames: {} } },
      hostDisplaySettings: {
        enabled: true,
        showBanner: true,
        showWatermark: true,
        showBorder: true,
        watermarkContent: 'name',
        watermarkPosition: 'center',
        watermarkOpacity: 18,
        watermarkSize: 'medium',
        autoColorByEnv: true,
        textColor: '',
      },
    });
  });

  await options.evaluate(async () => {
    const rootDir = await navigator.storage.getDirectory();
    const dir = await rootDir.getDirectoryHandle('terminal-logs', { create: true });
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('sshpad-fs', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('handles')) req.result.createObjectStore('handles');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('handles', 'readwrite');
      tx.objectStore('handles').put(dir, 'recording-dir');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    await chrome.runtime.sendMessage({ type: 'recording-settings', dirName: dir.name });
  });

  // ---- 1. Static hero & bar screenshots (1280x760) -------------------------
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto(`${origin}/luna/`);
  await page.locator('[data-sshpad-ui="banner"]').waitFor();
  await wait(1100);
  // Pre-run one command so the static hero looks alive.
  await page.locator('aside[data-sshpad]').getByRole('button', { name: '磁盘占用' }).click();
  await wait(950);
  await page.screenshot({ path: join(outDir, 'overview.png') });
  await page.locator('aside[data-sshpad]').screenshot({ path: join(outDir, 'bar.png') });

  // ---- 2. GIF: Host identity, env switching & custom remark/font color -----
  await page.setViewportSize({ width: 1080, height: 620 });
  await page.reload();
  await page.locator('[data-sshpad-ui="banner"]').waitFor();
  await wait(1000);
  {
    const dir = join(scratch, 'gif-host');
    await mkdir(dir, { recursive: true });
    const rec = createRecorder(page, dir);
    const banner = page.locator('[data-sshpad-ui="banner"]');

    await rec.snap(1100);
    // Switch prod -> staging (amber) -> dev (green) -> back to prod (red).
    await rec.moveAndClick(page.getByRole('button', { name: 'staging-api-01' }), { holdAfter: 1000 });
    await rec.moveAndClick(page.getByRole('button', { name: 'dev-app-01' }), { holdAfter: 1000 });
    await rec.moveAndClick(page.getByRole('button', { name: 'prod-db-01' }), { holdAfter: 800 });

    // Open inline note editor, enter custom remark + pick vivid yellow font color, save.
    await rec.moveAndClick(banner.getByRole('button', { name: '编辑当前主机备注' }), { holdAfter: 500 });
    const noteInput = banner.getByRole('textbox', { name: '本地主机备注' });
    await rec.typeSlow(noteInput, '支付主库-禁止DROP', { stepMs: 110, endHold: 400 });
    await rec.moveAndClick(banner.getByRole('button', { name: '字体颜色 亮黄' }), { holdAfter: 550 });
    await rec.moveAndClick(banner.getByRole('button', { name: '保存', exact: true }), { holdAfter: 1500 });
    await page.evaluate(() => window.demoHidePointer());
    await rec.snap(1400);

    await encodeGif(rec.frames, join(outDir, 'demo-host-identity.gif'), dir);
  }

  // ---- 3. Static Options screenshots (with the saved custom host note!) ----
  await options.bringToFront();
  await options.reload();
  await wait(600);
  // Mask local loopback origin to a clean example domain for docs screenshots.
  await options.evaluate(actualOrigin => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && node.nodeValue.includes(actualOrigin)) {
        node.nodeValue = node.nodeValue.replaceAll(actualOrigin, 'https://jump.example.com');
      }
    }
  }, origin);
  await options.locator('#host-display').scrollIntoViewIfNeeded();
  await wait(200);
  await options.screenshot({ path: join(outDir, 'settings-host.png') });
  await options.locator('#library').scrollIntoViewIfNeeded();
  await wait(200);
  await options.screenshot({ path: join(outDir, 'settings.png') });

  // Reset custom note so subsequent GIFs show clean default JumpServer state.
  await worker.evaluate(() => chrome.storage.local.set({ hostNotes: {} }));

  // ---- 4. GIF: Command bar submit, "/" filter & credential double-click ----
  await page.bringToFront();
  await page.reload();
  await page.locator('[data-sshpad-ui="banner"]').waitFor();
  await wait(1000);
  {
    const dir = join(scratch, 'gif-cmd');
    await mkdir(dir, { recursive: true });
    const rec = createRecorder(page, dir);
    const bar = page.locator('aside[data-sshpad]');

    await rec.snap(800);
    await rec.moveAndClick(bar.getByRole('button', { name: '磁盘占用' }), { holdAfter: 950 });
    await rec.moveAndClick(bar.getByRole('button', { name: '系统负载' }), { holdAfter: 850 });

    // Open "/" search filter and type "mysql".
    await rec.moveAndClick(bar.getByRole('button', { name: '筛选快捷命令' }), { holdAfter: 350 });
    const search = bar.locator('input.search');
    await rec.typeSlow(search, 'mysql', { stepMs: 110, endHold: 750 });
    await search.press('Escape');
    await wait(120);
    await rec.snap(550);

    // Credential double-click confirmation on "主库连接".
    await rec.moveAndClick(bar.getByRole('button', { name: '主库连接' }), { holdAfter: 1050 });
    await rec.moveAndClick(bar.getByRole('button', { name: '主库连接' }), { holdAfter: 1200 });
    await page.evaluate(() => window.demoHidePointer());
    await rec.snap(900);

    await encodeGif(rec.frames, join(outDir, 'demo-commands.gif'), dir);
  }

  // ---- 5. GIF: Alt+K Quick Connect fuzzy search & one-click tab switch -----
  await page.reload();
  await page.locator('[data-sshpad-ui="banner"]').waitFor();
  await wait(1000);
  {
    const dir = join(scratch, 'gif-qc');
    await mkdir(dir, { recursive: true });
    const rec = createRecorder(page, dir);
    const bar = page.locator('aside[data-sshpad]');

    await rec.snap(750);
    await rec.moveAndClick(bar.getByRole('button', { name: '快捷连接终端' }), { holdAfter: 750 });
    const qcInput = bar.getByRole('searchbox', { name: '搜索终端资产' });
    await rec.typeSlow(qcInput, 'prod', { stepMs: 120, endHold: 600 });
    await rec.typeSlow(qcInput, ' redis', { stepMs: 120, endHold: 850 });
    await qcInput.fill('');
    await wait(100);
    await rec.snap(450);
    await rec.typeSlow(qcInput, 'staging', { stepMs: 110, endHold: 500 });
    await rec.moveAndClick(bar.getByRole('button', { name: '切换到已打开的 staging-api-01' }), { holdAfter: 1200 });
    await page.evaluate(() => window.demoHidePointer());
    await rec.snap(900);

    await encodeGif(rec.frames, join(outDir, 'demo-quick-connect.gif'), dir);
  }

  // ---- 6. GIF: Live terminal output recording & auto-save ------------------
  await page.reload();
  await page.locator('[data-sshpad-ui="banner"]').waitFor();
  await wait(1000);
  {
    const dir = join(scratch, 'gif-rec');
    await mkdir(dir, { recursive: true });
    const rec = createRecorder(page, dir);
    const bar = page.locator('aside[data-sshpad]');

    await rec.snap(750);
    await rec.moveAndClick(bar.getByRole('button', { name: '开始录制终端输出' }), { holdAfter: 650 });
    await rec.moveAndClick(bar.getByRole('button', { name: '慢查询状态' }), { holdAfter: 900 });
    await rec.moveAndClick(bar.getByRole('button', { name: '磁盘占用' }), { holdAfter: 900 });
    await rec.moveAndClick(bar.getByRole('button', { name: '停止录制并保存' }), { holdAfter: 1400 });
    await page.evaluate(() => window.demoHidePointer());
    await rec.snap(1100);

    await encodeGif(rec.frames, join(outDir, 'demo-recording.gif'), dir);
  }

  await ctx.close();

  // Print generated sizes so we can confirm everything is crisp and lightweight.
  for (const name of [
    'overview.png',
    'bar.png',
    'settings-host.png',
    'settings.png',
    'demo-host-identity.gif',
    'demo-commands.gif',
    'demo-quick-connect.gif',
    'demo-recording.gif',
  ]) {
    const info = await stat(join(outDir, name));
    console.log(`${name.padEnd(26)} ${(info.size / 1024).toFixed(1)} KB`);
  }
} finally {
  server.close();
  await rm(scratch, { recursive: true, force: true });
}
