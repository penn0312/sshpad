// Generates 1280x800 (24-bit RGB PNG, no alpha) screenshots for Chrome Web Store & Edge Add-ons listings.
// Uses local Luna/KoKo fixtures with visual styling overlaid only for screenshots;
// does not modify tests/ or extension/.
import { once } from 'node:events';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';

const root = new URL('../', import.meta.url).pathname;
const outDir = join(root, 'docs/store');
const fixtureHtml = await readFile(join(root, 'tests/luna-fixture.html'), 'utf8');
const kokoHtml = await readFile(join(root, 'tests/koko-fixture.html'), 'utf8');

const lunaOverlay = `
<style>
  html, body { height: 100%; background: #14161a; color: #c8cdd6; font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif; overflow: hidden; }
  .tab-bar { background: #1b1e24; border-bottom: 1px solid #2b303a; height: 38px; display: flex; align-items: flex-end; padding: 0 12px; gap: 4px; }
  .tabs ul { gap: 4px; }
  .tabs li { list-style: none; }
  .tabs li button {
    background: transparent; color: #8b94a3; border: 1px solid transparent; border-bottom: none;
    border-radius: 6px 6px 0 0; padding: 7px 16px; font-size: 12px; cursor: pointer;
  }
  .tabs li.active button { background: #0f1115; color: #e6ebf2; border-color: #2b303a; font-weight: 500; }
  #winContainer { height: calc(100vh - 38px) !important; background: #0f1115; }
  .content-windows { display: flex; flex: 1; min-height: 0; position: relative; }
  elements-content-window { display: none; flex: 1; min-height: 0; }
  elements-content-window:has(> .window.active) { display: flex; }
  .window.active { display: flex; flex: 1; min-height: 0; }
  .view, .sub-view, elements-connector-koko, elements-iframe { display: flex; flex: 1; min-height: 0; }
  iframe { border: none; width: 100%; height: 100%; flex: 1; }
  .content-footer { display: none; }
</style>
<script>
  window.addEventListener('DOMContentLoaded', () => {
    const windows = document.querySelector('.content-windows');
    const tabs = document.querySelector('.tabs ul');
    const btnA = document.querySelector('#View_A button');
    const btnB = document.querySelector('#View_B button');
    if (btnA) btnA.textContent = 'prod-db-01';
    if (btnB) btnB.textContent = 'staging-api-01';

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
  });
</script>
`;

const kokoOverlay = `
<style>
  html, body {
    margin: 0; height: 100%; background: #0f1115; color: #d8dee9;
    font: 14px/1.65 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    overflow: hidden;
  }
  #terminal-input { position: absolute; opacity: 0; pointer-events: none; }
  .mock-term { padding: 18px 22px; white-space: pre; }
  .muted { color: #6b7688; }
  .green { color: #8fbcbb; }
  .accent { color: #88c0d0; }
  .ok { color: #a3be8c; }
  .warn { color: #ebcb8b; }
  .cursor { display: inline-block; width: 8px; height: 15px; background: #d8dee9; vertical-align: -2px; margin-left: 2px; }
</style>
<div class="mock-term"><span class="muted">Last login: Thu Dec 17 10:15:10 2026 from 10.24.0.5</span>
<span class="muted">Welcome to JumpServer Luna SSH Session · prod-db-01 (Ubuntu 24.04.1 LTS · 10.24.8.20)</span>

<span class="green">ops@prod-db-01</span>:<span class="accent">/var/lib/mysql</span>$ uptime &amp;&amp; whoami
 17:58:04 up 68 days,  4:12,  1 user,  load average: 0.36, 0.42, 0.39
ops

<span class="green">ops@prod-db-01</span>:<span class="accent">/var/lib/mysql</span>$ df -h / /var/lib/mysql
Filesystem      Size  Used Avail Use% Mounted on
/dev/nvme0n1p1  200G   84G  116G  42% /
/dev/nvme1n1    500G  218G  282G  44% /var/lib/mysql

<span class="green">ops@prod-db-01</span>:<span class="accent">/var/lib/mysql</span>$ systemctl status mysql --no-pager -n 4
<span class="ok">●</span> mysql.service - MySQL Community Server 8.0
     Loaded: loaded (/etc/systemd/system/mysql.service; enabled)
     Active: <span class="ok">active (running)</span> since Mon 2026-10-10 09:15:22 CST; 2 months ago
   Main PID: 18422 (mysqld)
     Memory: 16.4G (peak: 18.2G)

<span class="green">ops@prod-db-01</span>:<span class="accent">/var/lib/mysql</span>$ <span class="cursor"></span></div>
`;

const demoAssets = [
  {
    id: 'asset-db-01',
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
    id: 'asset-app-01',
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
    id: 'asset-redis-01',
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

const server = createServer((req, res) => {
  if (req.url.startsWith('/api/v1/perms/users/self/assets/')) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ count: demoAssets.length, results: demoAssets }));
    return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.url.startsWith('/koko/connect/')) {
    res.end(kokoHtml + kokoOverlay);
  } else {
    res.end(fixtureHtml + lunaOverlay);
  }
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;

const scratch = await mkdtemp(join(tmpdir(), 'sshpad-store-'));
try {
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
    viewport: { width: 1280, height: 800 },
  });

  const cdp = await ctx.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: extDir });
  const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');

  const options = await ctx.newPage();
  await options.setViewportSize({ width: 1280, height: 800 });
  await options.goto(`chrome-extension://${id}/options.html`);
  await options.locator('#origin').fill(origin);
  await options.getByRole('button', { name: '添加或授权站点', exact: true }).click();
  await options.getByText(origin, { exact: true }).waitFor();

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
            mk('m1', '主库连接', 'mysql -hdb-master.internal -uapp -A -p', 'red'),
            mk('m2', '只读从库', 'mysql -hdb-replica.internal -ureadonly -A', 'blue'),
            mk('m3', '慢查询状态', 'mysql -e "SHOW PROCESSLIST;"'),
          ],
        },
        {
          id: 'deploy',
          name: '发布运维',
          commands: [
            mk('d1', '拉取代码', 'cd /opt/app && git pull'),
            mk('d2', '重启服务', 'systemctl restart app', 'amber'),
            mk('d3', '实时日志', 'tail -f /var/log/app/current.log'),
            mk('d4', 'Nginx 重载', 'nginx -t && systemctl reload nginx', 'blue'),
          ],
        },
        {
          id: 'diag',
          name: '系统诊断',
          commands: [
            mk('x1', '磁盘占用', 'df -h', 'green'),
            mk('x2', '内存排行', 'ps aux --sort=-%mem | head -18'),
            mk('x3', '系统负载', 'uptime && whoami', 'purple'),
            mk('x4', '监听端口', 'ss -tulpn'),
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
        watermarkOpacity: 20,
        watermarkSize: 'medium',
        autoColorByEnv: true,
        textColor: '',
      },
    });
  });

  await mkdir(outDir, { recursive: true });

  // Screenshot 1: Luna terminal with host identity banner, watermark & command bar at 1280x800
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${origin}/luna/`);
  await page.locator('[data-sshpad-ui="banner"]').waitFor();
  await page.locator('aside[data-sshpad]').waitFor();
  await wait(1200);
  await page.screenshot({ path: join(outDir, 'screenshot-1-terminal.png') });

  // Screenshot 3: Quick Connect palette overlay at 1280x800
  await page.locator('aside[data-sshpad]').getByRole('button', { name: '快捷连接终端' }).click();
  await page.locator('aside[data-sshpad]').getByText('prod-redis-01').waitFor();
  await wait(350);
  await page.screenshot({ path: join(outDir, 'screenshot-3-quick-connect.png') });
  await page.keyboard.press('Escape');

  // Seed one local host note so Options host-display preview & note table look realistic
  const banner = page.locator('[data-sshpad-ui="banner"]');
  await banner.getByRole('button', { name: '编辑当前主机备注' }).click();
  await banner.getByRole('textbox', { name: '本地主机备注' }).fill('支付主库-禁止DROP');
  await banner.getByRole('button', { name: '保存', exact: true }).click();
  await wait(350);

  // Screenshot 2 & 4: Options page (command library & host display settings) at 1280x800
  await options.bringToFront();
  await options.reload();
  await wait(800);
  await options.evaluate((actualOrigin) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && node.nodeValue.includes(actualOrigin)) {
        node.nodeValue = node.nodeValue.replaceAll(actualOrigin, 'https://jump.example.com');
      }
    }
  }, origin);
  await options.locator('#library').evaluate(el => el.scrollIntoView({ block: 'start' }));
  await wait(250);
  await options.screenshot({ path: join(outDir, 'screenshot-2-options.png') });

  await options.locator('#host-display').evaluate(el => el.scrollIntoView({ block: 'start' }));
  await wait(250);
  await options.screenshot({ path: join(outDir, 'screenshot-4-host-display.png') });

  console.log('Generated 4 store screenshots (1280x800) in docs/store/');
  await ctx.close();
} finally {
  server.close();
  await rm(scratch, { recursive: true, force: true });
}
