import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import { validateLibrary } from '../extension/library.js';
import { parseSendString, usesSendString } from '../extension/send-string.js';

const fixture = await readFile(new URL('./luna-fixture.html', import.meta.url));
const terminal = await readFile(new URL('./koko-fixture.html', import.meta.url));
let lastAssetsOrgHeader = null;
const fixtureAssets = [
  {
    id: 'asset-prod-db',
    name: 'prod-db-01',
    address: '10.2.1.15',
    platform: { id: 1, name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ id: 'node-1', name: 'Production / MySQL' }],
    comment: 'primary mysql',
    org_id: 'org-test-1',
    org_name: 'Default',
    is_active: true,
    connectivity: { value: 'ok', label: 'OK' },
  },
  {
    id: 'asset-tab-b',
    name: 'Tab B',
    address: '10.2.2.20',
    platform: { id: 1, name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ id: 'node-2', name: 'Production / Web' }],
    comment: 'web node',
    org_id: 'org-test-1',
    org_name: 'Default',
    is_active: true,
    connectivity: { value: 'ok', label: 'OK' },
  },
  {
    id: 'asset-staging-redis',
    name: 'staging-redis-02',
    address: '10.8.0.9',
    platform: { id: 1, name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ id: 'node-3', name: 'Staging / Cache' }],
    comment: 'cache node',
    org_id: 'org-test-1',
    org_name: 'Default',
    is_active: true,
    connectivity: { value: 'ok', label: 'OK' },
  },
  {
    id: 'asset-disabled',
    name: 'disabled-archive',
    address: '10.9.9.9',
    platform: { id: 1, name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ id: 'node-4', name: 'Archive' }],
    comment: 'offline',
    org_id: 'org-test-1',
    org_name: 'Default',
    is_active: false,
    connectivity: { value: 'err', label: 'Err' },
  },
  {
    id: 'asset-dup-1',
    name: 'dup-host',
    address: '10.5.0.1',
    platform: { id: 1, name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ id: 'node-5', name: 'Cluster / Alpha' }],
    comment: 'cluster alpha',
    org_id: 'org-test-1',
    org_name: 'Default',
    is_active: true,
    connectivity: { value: 'ok', label: 'OK' },
  },
  {
    id: 'asset-dup-2',
    name: 'dup-host',
    address: '10.5.0.2',
    platform: { id: 1, name: 'Linux' },
    type: { value: 'linux', label: 'Linux' },
    category: { value: 'host', label: 'Host' },
    nodes: [{ id: 'node-6', name: 'Cluster / Beta' }],
    comment: 'cluster beta',
    org_id: 'org-test-1',
    org_name: 'Default',
    is_active: true,
    connectivity: { value: 'ok', label: 'OK' },
  },
];
const serveFixture = (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/v1/perms/users/self/assets/')) {
    lastAssetsOrgHeader = request.headers['x-jms-org'] ?? null;
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();
    const limit = Math.max(1, Number(url.searchParams.get('limit')) || 200);
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    const matched = search
      ? fixtureAssets.filter(item =>
          [item.name, item.address, item.comment, ...(item.nodes || []).map(n => n.name)]
            .some(val => String(val || '').toLowerCase().includes(search)))
      : fixtureAssets;
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.end(JSON.stringify({ count: matched.length, results: matched.slice(offset, offset + limit) }));
    return;
  }
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.end(request.url.startsWith('/koko/connect/') ? terminal : fixture);
};
const servers = [createServer(serveFixture), createServer(serveFixture)];
const [origin, otherOrigin] = await Promise.all(servers.map(async server => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}));
const scratch = await mkdtemp(join(tmpdir(), 'sshpad-test-'));
const source = new URL('../extension/', import.meta.url);
const extension = join(scratch, 'extension');
const contexts = [];

async function launch(path, profile) {
  const context = await chromium.launchPersistentContext(join(scratch, profile), {
    channel: 'chromium', headless: true, ignoreDefaultArgs: ['--disable-extensions'], colorScheme: 'dark',
    args: ['--enable-unsafe-extension-debugging'],
  });
  contexts.push(context);
  const browserCDP = await context.browser().newBrowserCDPSession();
  const { id } = await browserCDP.send('Extensions.loadUnpacked', { path });
  return [context, id, browserCDP];
}

async function until(fn, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await fn();
    if (result) return result;
    await wait(80);
  }
  throw new Error(`Timed out: ${description}`);
}

try {
  const [unpacked, originalId] = await launch(decodeURIComponent(source.pathname), 'original');
  const originalOptions = await unpacked.newPage();
  await originalOptions.goto(`chrome-extension://${originalId}/options.html`);
  await originalOptions.getByText('尚未授权 JumpServer 站点。').waitFor();
  const denied = await unpacked.newPage();
  await denied.goto(`${origin}/luna/`);
  assert.equal(await denied.locator('[data-sshpad]').count(), 0);
  assert.equal(await denied.locator('[data-sshpad-ui]').count(), 0);
  await unpacked.close();

  await cp(source, extension, { recursive: true });
  const manifestPath = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  // The test-only copy pregrants loopback so Chrome's native modal does not
  // block a headless run. All registration, UI and execution code is unchanged.
  manifest.host_permissions = ['http://127.0.0.1/*'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  const [context, id, browserCDP] = await launch(extension, 'fixture-profile');
  const options = await context.newPage();
  const page = await context.newPage();
  await options.goto(`chrome-extension://${id}/options.html`);
  await options.getByText('尚未授权 JumpServer 站点。').waitFor();
  async function addSite(site) {
    await options.locator('#origin').fill(site);
    await options.getByRole('button', { name: '添加或授权站点', exact: true }).click();
    await options.getByText(site, { exact: true }).waitFor();
  }
  await addSite(origin);
  // First-run path: the empty state can seed real commands with one click.
  await options.getByRole('button', { name: '用示例命令库试用' }).click();
  await options.getByText('示例命令已添加，可以按需修改或删除。').waitFor();
  await options.getByText('当前共 3 条快捷命令').waitFor();
  await options.getByLabel('全选命令').check();
  options.once('dialog', dialog => dialog.accept());
  await options.getByRole('button', { name: '删除所选' }).click();
  await options.getByText('已删除 3 条命令。').waitFor();
  const worker = context.serviceWorkers()[0];
  await worker.evaluate(async () => {
    const { sites } = await chrome.storage.local.get('sites');
    const [{ groups, ...legacySite }] = sites;
    await chrome.storage.local.set({ site: legacySite });
    await chrome.storage.local.remove('sites');
  });
  await options.reload();
  await options.getByText(origin, { exact: true }).waitFor();
  await addSite(otherOrigin);
  await options.getByText(origin, { exact: true }).waitFor();
  const example = JSON.parse(await readFile(new URL('../examples/commands.example.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateLibrary(example), example);
  for (const sourceId of ['local', '__proto__', 'nested/path']) {
    assert.throws(() => validateLibrary({ ...example, sourceId }));
  }
  const invalidColor = structuredClone(example);
  invalidColor.groups[0].commands[0].color = 'constructor';
  assert.throws(() => validateLibrary(invalidColor));
  const legacy = { ...example, sourceId: `securecrt-${'a'.repeat(32)}` };
  assert.equal(validateLibrary(legacy).sourceId, legacy.sourceId);

  const initial = {
    version: 1, sourceId: 'fixture-library',
    groups: [
      { id: 'group-one', name: 'First group', commands: [
        { id: 'path', name: 'Fixture path', command: 'pwd' },
        { id: 'user', name: 'Fixture user', command: 'whoami' },
      ] },
      { id: 'group-two', name: 'Second group', commands: [
        { id: 'echo', name: 'Fixture echo', command: 'echo fixture' },
      ] },
    ],
  };
  async function importFile(data, summary) {
    await options.bringToFront();
    await options.locator('#file').setInputFiles({
      name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
    });
    await options.getByText(summary, { exact: true }).waitFor();
    await options.getByRole('button', { name: '确认导入' }).click();
    await options.getByText('命令库已更新。').waitFor();
  }
  await importFile(initial, '新增 3 条 · 删除 0 条 · 修改 0 条');
  await importFile(initial, '新增 0 条 · 删除 0 条 · 修改 0 条');
  await options.getByText('当前共 3 条快捷命令').waitFor();
  const updated = structuredClone(initial);
  updated.groups[0].commands[0].command = 'pwd -P';
  updated.groups[0].commands.pop();
  updated.groups[1].commands.push({ id: 'date', name: 'Fixture date', command: 'date', color: 'amber' });
  await importFile(updated, '新增 1 条 · 删除 1 条 · 修改 1 条');

  await page.bringToFront();
  await page.goto(`${origin}/luna/`);
  await page.locator('#winContainer > [data-sshpad]').waitFor();
  assert(await page.locator('[data-sshpad]').evaluate(bar => {
    const { top, bottom } = bar.getBoundingClientRect();
    return top > innerHeight * 0.8 && bottom <= innerHeight;
  }));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Accessibility.enable');
  async function nodes() {
    return (await cdp.send('Accessibility.getFullAXTree')).nodes;
  }
  async function button(name, disabled = false) {
    return until(async () => (await nodes()).find(node => node.role?.value === 'button' && node.name?.value === name &&
      Boolean(node.properties?.find(property => property.name === 'disabled')?.value.value) === disabled), name);
  }
  async function commandQuad(name) {
    const node = await button(name);
    const { quads } = await cdp.send('DOM.getContentQuads', { backendNodeId: node.backendDOMNodeId });
    return quads[0];
  }
  async function click(name) {
    const [x1, y1, , , x3, y3] = await commandQuad(name);
    await page.mouse.click((x1 + x3) / 2, (y1 + y3) / 2);
  }
  async function status(text) {
    await until(async () => (await nodes()).some(node => String(node.name?.value).includes(text)), text);
  }
  const received = () => page.evaluate(() => window.received.map(({ id, command }) => [id, command]));
  const fixtureButtons = ['Fixture path', 'Fixture echo', 'Fixture date'];
  for (const name of fixtureButtons) await button(name);
  assert.deepEqual((await nodes()).filter(node => node.role?.value === 'button' && node.name?.value.startsWith('Fixture '))
    .map(node => node.name.value), fixtureButtons);
  await click('Fixture path');
  await until(async () => (await received()).length === 1, 'A received one submission');
  assert.deepEqual(await received(), [['A', 'pwd -P\r']]);
  await page.waitForFunction(() => document.activeElement === document.querySelector('#ko-A') &&
    document.activeElement.contentDocument.activeElement.id === 'terminal-input');
  await page.keyboard.type('fixture-user');
  assert.equal(await page.frameLocator('#ko-A').locator('#terminal-input').inputValue(), 'fixture-user');
  assert.equal(await page.frameLocator('#ko-B').locator('#terminal-input').inputValue(), '');
  assert.deepEqual(await received(), [['A', 'pwd -P\r']]);

  await page.getByRole('button', { name: 'Tab B' }).click();
  await page.waitForFunction(() => document.querySelector('#View_B.active'));
  // Wait for the displayed target sampled by the real extension to update.
  await wait(800);
  await click('Fixture echo');
  await until(async () => (await received()).length === 2, 'B received one submission');
  assert.deepEqual(await received(), [['A', 'pwd -P\r'], ['B', 'echo fixture\r']]);

  await page.evaluate(() => window.split());
  await button('Fixture path', true);
  await status('当前标签有分屏');
  await page.evaluate(() => document.querySelector('#extra-pane').remove());
  await button('Fixture path');

  // Change tabs during the real mouse click, ahead of the worker's send.
  await page.evaluate(() => document.addEventListener('click', event => {
    if (event.composedPath().some(node => node.dataset?.sshpad !== undefined)) window.activate('A');
  }, { capture: true, once: true }));
  await click('Fixture path');
  await status('当前 SSH 终端已切换');
  assert.equal((await received()).length, 2);

  await page.evaluate(() => { document.querySelector('#ko-A').contentWindow.state.connection.socket.readyState = WebSocket.CLOSED; });
  await button('Fixture path', true);
  await status('未连接或已断开');
  await page.evaluate(() => {
    document.querySelector('#ko-A').contentWindow.state.connection.socket.readyState = WebSocket.OPEN;
    document.querySelector('#winContainer').classList.remove('batch-input');
  });
  await status('Luna 未启用');
  await page.evaluate(() => {
    document.querySelector('#winContainer').classList.add('batch-input');
    document.querySelector('#ko-A').contentWindow.state.clipboard.defaultAccess.paste.enabled = false;
  });
  await status('KoKo 会话未允许');
  await button('Fixture path', true);

  await page.reload();
  await page.locator('#winContainer > [data-sshpad]').waitFor();
  await click('Fixture path');
  await until(async () => (await received()).length === 1, 'A received persisted command after page refresh');
  assert.deepEqual(await received(), [['A', 'pwd -P\r']]);
  async function saveCommand(name, command, setup) {
    if (setup) await setup();
    await options.getByLabel('命令名称').fill(name);
    await options.getByLabel('单行命令').fill(command);
    await options.getByRole('button', { name: '保存命令' }).click();
    await options.locator('#command-dialog').waitFor({ state: 'hidden' });
  }

  await options.bringToFront();
  await options.getByRole('button', { name: '添加命令' }).click();
  await saveCommand('Fixture manual', 'echo manual && whoami', async () => {
    await options.getByLabel('分组', { exact: true }).selectOption({ label: 'First group' });
    await options.getByRole('radio', { name: '绿色' }).check();
  });
  await options.getByRole('button', { name: '添加命令' }).click();
  await saveCommand('Fixture local', 'printf local', async () => {
    await options.getByLabel('分组', { exact: true }).selectOption({ label: '新建分组' });
    await options.getByLabel('新分组名称').fill('Local group');
  });
  await options.getByRole('button', { name: '编辑 Fixture path' }).click();
  await saveCommand('Fixture edited', 'pwd -L');
  options.once('dialog', dialog => dialog.accept());
  await options.getByRole('button', { name: '删除 Fixture echo' }).click();
  await options.getByRole('button', { name: '删除 Fixture echo' }).waitFor({ state: 'detached' });
  await options.getByText('当前共 4 条快捷命令').waitFor();

  // Upstream edits of locally edited and deleted records must not undo the local actions.
  const incoming = structuredClone(updated);
  incoming.groups[0].commands[0].command = 'pwd --';
  incoming.groups[1].commands[0].command = 'echo upstream';
  await importFile(incoming, '新增 0 条 · 删除 0 条 · 修改 0 条');
  await options.reload();
  await options.getByText('当前共 4 条快捷命令').waitFor();
  assert.equal(await options.getByRole('button', { name: '删除 Fixture echo' }).count(), 0);
  await page.bringToFront();
  await page.setViewportSize({ width: 330, height: 650 });
  await page.reload();
  const wrappedButtons = ['Fixture edited', 'Fixture manual', 'Fixture date', 'Fixture local'];
  const quads = await Promise.all(wrappedButtons.map(commandQuad));
  assert(quads.at(-1)[1] > quads[0][1], 'Later buttons wrap onto a lower row');
  assert(quads.every((quad, index) => index === 0 || quad[1] >= quads[index - 1][1]), 'Wrapping keeps command order');
  assert(quads.every(quad => quad[0] >= 0 && quad[2] <= 330), 'Buttons fit horizontally');
  assert.equal((await nodes()).filter(node => node.name?.value === 'Fixture echo').length, 0);
  await click('Fixture manual');
  await until(async () => (await received()).length === 1, 'Manual command sent');
  await click('Fixture edited');
  await until(async () => (await received()).length === 2, 'Edited command sent');
  assert.deepEqual(await received(), [['A', 'echo manual && whoami\r'], ['A', 'pwd -L\r']]);
  await options.bringToFront();
  const otherSite = options.locator('#site-list li').filter({ hasText: otherOrigin });
  await otherSite.getByRole('button', { name: '显示分组' }).click();
  await options.getByLabel('显示所有分组（含以后新增）').uncheck();
  await options.getByLabel('First group', { exact: true }).uncheck();
  await options.getByLabel('Local group', { exact: true }).uncheck();
  await options.getByRole('button', { name: '保存分组设置' }).click();
  await otherSite.getByText('已选 1 个分组').waitFor();
  const otherPage = await context.newPage();
  await otherPage.goto(`${otherOrigin}/luna/`);
  await otherPage.locator('[data-sshpad]').waitFor();
  const otherCDP = await context.newCDPSession(otherPage);
  const otherNames = async () => (await otherCDP.send('Accessibility.getFullAXTree')).nodes
    .filter(node => node.role?.value === 'button' && node.name?.value.startsWith('Fixture '))
    .map(node => node.name.value);
  await until(async () => (await otherNames()).length, 'Site-specific commands render');
  assert.deepEqual(await otherNames(), ['Fixture date']);
  await page.bringToFront();
  await button('Fixture manual');

  await options.bringToFront();
  const editDate = options.getByRole('button', { name: '编辑 Fixture date' });
  await editDate.click();
  assert(await options.getByRole('radio', { name: '琥珀色' }).isChecked());
  await options.getByRole('radio', { name: '红色' }).check();
  await options.getByRole('button', { name: '保存命令' }).click();
  await options.locator('#command-dialog').waitFor({ state: 'hidden' });
  await options.locator('.color-badge[data-color="red"]').getByText('红色').waitFor();
  await editDate.click();
  await options.getByRole('radio', { name: '默认' }).check();
  await options.getByRole('button', { name: '保存命令' }).click();
  await options.locator('.color-badge[data-color="red"]').waitFor({ state: 'detached' });
  await editDate.click();
  assert(await options.getByRole('radio', { name: '默认' }).isChecked());
  await options.getByRole('radio', { name: '红色' }).check();
  await options.getByRole('button', { name: '保存命令' }).click();
  await options.locator('#command-dialog').waitFor({ state: 'hidden' });

  async function renameGroup(oldName, newName) {
    await options.getByRole('button', { name: `重命名分组 ${oldName}` }).click();
    await options.getByLabel('分组名称', { exact: true }).fill(newName);
    await options.getByRole('button', { name: '保存分组名称' }).click();
    await options.getByRole('button', { name: `重命名分组 ${newName}` }).waitFor();
  }
  await renameGroup('Second group', 'Reviewed group');
  await renameGroup('Local group', 'Local renamed');
  await otherSite.getByRole('button', { name: '显示分组' }).click();
  assert(await options.getByLabel('Reviewed group', { exact: true }).isChecked());
  assert(!await options.getByLabel('Local renamed', { exact: true }).isChecked());
  await options.locator('#cancel-site-groups').click();

  incoming.groups[1].name = 'Upstream group';
  incoming.groups[1].commands.find(entry => entry.id === 'date').command = 'date -u';
  incoming.groups[1].commands.find(entry => entry.id === 'date').color = 'purple';
  await importFile(incoming, '新增 0 条 · 删除 0 条 · 修改 1 条');
  await options.reload();
  await options.getByRole('button', { name: '重命名分组 Reviewed group' }).waitFor();
  await options.locator('.color-badge[data-color="green"]').getByText('绿色').waitFor();
  await otherPage.bringToFront();
  assert.deepEqual(await otherNames(), ['Fixture date']);
  await page.bringToFront();
  await status('Reviewed group');
  await until(async () => {
    const current = (await nodes()).find(node => node.name?.value === 'Fixture date' && node.role?.value === 'button');
    if (!current) return false;
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: current.backendDOMNodeId });
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: `function () {
        return this.textContent === 'Fixture date' && this.title === 'Fixture date\\ndate -u' &&
          getComputedStyle(this).backgroundColor === 'rgb(125, 34, 43)';
      }`,
      returnByValue: true,
    });
    return result.value;
  }, 'Red command displays its original name and updated command');
  await click('Fixture date');
  await until(async () => (await received()).length === 3, 'Colored command submits once');
  assert.deepEqual((await received()).at(-1), ['A', 'date -u\r']);

  // ---- Event-driven refresh, filtering and credential confirmation ----
  // The bar must react to a library change pushed by the worker, with no poll.
  await page.bringToFront();
  const beforePush = await received();
  await options.bringToFront();
  await page.evaluate(() => { window.barSyncs = 0; });
  await options.getByRole('button', { name: '添加命令' }).click();
  await saveCommand('Fixture pushed', 'echo pushed');
  await page.bringToFront();
  await until(async () => (await nodes()).some(node => node.name?.value === 'Fixture pushed'), 'Pushed command appears');

  // Filtering narrows the bar without touching the terminal.
  const search = page.locator('aside[data-sshpad] input.search');
  await page.locator('aside[data-sshpad] button[aria-label="筛选快捷命令"]').click();
  await search.waitFor();
  await search.fill('pushed');
  await until(async () => {
    const names = (await nodes()).filter(node => node.role?.value === 'button' &&
      String(node.name?.value).startsWith('Fixture ')).map(node => node.name.value);
    return names.length === 1 && names[0] === 'Fixture pushed';
  }, 'Filtering keeps only the match');
  await search.press('Escape');
  await until(async () => (await nodes()).some(node => node.name?.value === 'Fixture date'), 'Escape restores the full bar');
  assert.equal(await search.isVisible(), false);

  // A shortcut carrying a literal secret needs a second click.
  await options.bringToFront();
  await options.getByRole('button', { name: '添加命令' }).click();
  await saveCommand('Fixture secret', 'MYSQL_PWD=hunter2 mysql -hdb -u a');
  await page.bringToFront();
  await button('Fixture secret');
  const secretBefore = (await received()).length;
  await click('Fixture secret');
  await status('再点一次提交');
  assert.equal((await received()).length, secretBefore, 'A credential shortcut does not fire on the first click');
  await click('Fixture secret');
  await until(async () => (await received()).length === secretBefore + 1, 'Second click submits the secret shortcut');
  assert.deepEqual((await received()).at(-1), ['A', 'MYSQL_PWD=hunter2 mysql -hdb -u a\r']);

  // Layout invariant: buttons and the tools column must never share pixels on
  // a row, and no wrapped row may end far short of the tools column.
  const layout = await page.evaluate(() => {
    const root = document.querySelector('[data-sshpad]').shadowRoot;
    const toolsEl = root.querySelector('.tools');
    const groupsEl = root.querySelector('.groups');
    const buttons = [...root.querySelectorAll('.groups button')];
    const toolsBox = toolsEl.getBoundingClientRect();
    const groupsBox = groupsEl.getBoundingClientRect();
    const rows = new Map();
    for (const button of buttons) {
      const box = button.getBoundingClientRect();
      const key = Math.round(box.top);
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(box);
    }
    const overlap = buttons.some(button => {
      const box = button.getBoundingClientRect();
      return box.right > toolsBox.left + 1 && box.top < toolsBox.bottom && box.bottom > toolsBox.top;
    });
    return {
      overlap,
      withinGroups: buttons.every(button => button.getBoundingClientRect().right <= groupsBox.right + 1),
      rowCount: rows.size,
      hasTools: Boolean(toolsEl),
    };
  });
  assert.equal(layout.overlap, false, 'Buttons must not overlap the tools column');
  assert.equal(layout.withinGroups, true, 'Buttons must stay inside the wrapping column');

  await options.bringToFront();
  await options.getByLabel('全选命令').check();
  await options.getByText('已选 6 条').waitFor();
  await options.getByLabel('全选命令').uncheck();
  await options.getByLabel('选择分组 First group').check();
  await options.getByLabel('选择命令 Fixture local').check();
  await options.getByText('已选 5 条').waitFor();
  options.once('dialog', dialog => dialog.accept());
  await options.getByRole('button', { name: '删除所选' }).click();
  await options.getByText('已删除 5 条命令。').waitFor();
  await options.getByText('当前共 1 条快捷命令').waitFor();
  await importFile(incoming, '新增 0 条 · 删除 0 条 · 修改 0 条');
  await options.getByText('当前共 1 条快捷命令').waitFor();
  await otherSite.getByRole('button', { name: '移除站点' }).click();
  await otherSite.waitFor({ state: 'detached' });
  await otherPage.bringToFront();
  await otherPage.locator('[data-sshpad]').waitFor({ state: 'detached' });
  await otherPage.reload();
  assert.equal(await otherPage.locator('[data-sshpad]').count(), 0);
  await page.bringToFront();
  await button('Fixture date');
  await page.goto(`${origin}/outside/`);
  assert.equal(await page.locator('[data-sshpad]').count(), 0);

  // Reproduce the unpacked reload after an extension update. Chrome clears
  // dynamic registrations, while the authorized site and library persist.
  const updateManifest = { ...manifest, version: `${manifest.version}.1` };
  await writeFile(manifestPath, JSON.stringify(updateManifest));
  const reloaded = await browserCDP.send('Extensions.loadUnpacked', { path: extension });
  assert.equal(reloaded.id, id);
  const updatedOptions = await context.newPage();
  await updatedOptions.goto(`chrome-extension://${id}/options.html`);
  assert.equal(await updatedOptions.evaluate(() => chrome.runtime.getManifest().version), updateManifest.version);
  await until(() => updatedOptions.evaluate(async () => {
    const registered = await chrome.scripting.getRegisteredContentScripts({ ids: ['sshpad-bar'] });
    return registered.length === 1;
  }), 'Registered content script after an unpacked update');
  await updatedOptions.getByText('当前共 1 条快捷命令').waitFor();
  await page.bringToFront();
  await page.goto(`${origin}/luna/?login_to=fixture`);
  await button('Fixture date');
  // Run a Send String recipe from the command editor through the KoKo iframe.
  const sendString = String.raw`sudo git pull\n\pfixture-user`;
  assert.deepEqual(parseSendString(sendString + String.raw`\n`), parseSendString(sendString));
  assert(!usesSendString(sendString, 'shell'));
  assert(!usesSendString(String.raw`printf '%s' '\n\p'`));
  assert(!usesSendString(String.raw`printf \\n\p`));
  await updatedOptions.bringToFront();
  await updatedOptions.getByRole('button', { name: '添加命令' }).click();
  await updatedOptions.getByLabel('分组', { exact: true }).selectOption({ label: 'Reviewed group' });
  await updatedOptions.getByLabel('命令名称').fill('Fixture Send String');
  assert.equal(await updatedOptions.getByLabel('发送模式').inputValue(), 'auto');
  await updatedOptions.getByLabel('单行命令').fill(sendString);
  await updatedOptions.getByRole('button', { name: '保存命令' }).click();
  await updatedOptions.locator('#command-dialog').waitFor({ state: 'hidden' });
  await updatedOptions.reload();
  await updatedOptions.getByRole('button', { name: '编辑 Fixture Send String' }).click();
  assert.equal(await updatedOptions.getByLabel('发送模式').inputValue(), 'auto');
  assert.equal(await updatedOptions.getByLabel('单行命令').inputValue(), sendString);
  await updatedOptions.locator('#cancel-command').click();

  await page.bringToFront();
  await page.evaluate(() => {
    document.querySelector('#ko-A').contentWindow.state.clipboard.defaultAccess.paste.textLimit = 13;
  });
  await status('Reviewed group');
  await button('Fixture Send String', true);
  assert.deepEqual(await received(), []);
  await page.evaluate(() => {
    document.querySelector('#ko-A').contentWindow.state.clipboard.defaultAccess.paste.textLimit = 14;
  });
  await click('Fixture Send String');
  await until(async () => (await received()).length === 2, 'Send String submits both lines');
  assert.deepEqual(await received(), [['A', 'sudo git pull\r'], ['A', 'fixture-user\r']]);
  const delay = await page.evaluate(() => window.received[1].time - window.received[0].time);
  assert(delay >= 950, `Expected a one-second pause, measured ${delay} ms`);

  await click('Fixture Send String');
  await page.waitForFunction(() => window.received.length === 3, undefined, { timeout: 750 });
  await page.getByRole('button', { name: 'Tab B' }).click();
  await status('当前 SSH 终端已切换');
  assert.deepEqual(await received(), [['A', 'sudo git pull\r'], ['A', 'fixture-user\r'], ['A', 'sudo git pull\r']]);

  // ---- Reordering, undo, export and folding ----
  const barNames = async () => (await nodes()).filter(node => node.role?.value === 'button' &&
    String(node.name?.value).startsWith('Fixture ')).map(node => node.name.value);
  await updatedOptions.bringToFront();
  await updatedOptions.getByRole('button', { name: '添加命令' }).click();
  await updatedOptions.getByLabel('分组', { exact: true }).selectOption({ label: 'Reviewed group' });
  await updatedOptions.getByLabel('命令名称').fill('Fixture second');
  // The editor previews the button as it will appear on the bar.
  assert.equal(await updatedOptions.locator('#command-preview').textContent(), 'Fixture second');
  await updatedOptions.getByRole('radio', { name: '绿色' }).check();
  assert.equal(await updatedOptions.locator('#command-preview').getAttribute('data-tone'), 'green');
  await updatedOptions.getByLabel('单行命令').fill('echo second');
  await updatedOptions.getByRole('button', { name: '保存命令' }).click();
  await updatedOptions.locator('#command-dialog').waitFor({ state: 'hidden' });
  await page.bringToFront();
  await until(async () => (await barNames()).includes('Fixture second'), 'New command reaches the bar');
  const barBefore = await barNames();
  assert.deepEqual([...barBefore].sort(), ['Fixture Send String', 'Fixture date', 'Fixture second']);
  const secondAt = barBefore.indexOf('Fixture second');
  assert(secondAt > 0, 'The new command is not first, so it can move up');
  const moved = [...barBefore];
  [moved[secondAt - 1], moved[secondAt]] = [moved[secondAt], moved[secondAt - 1]];

  await updatedOptions.bringToFront();
  const handle = updatedOptions.getByRole('button', { name: '拖动排序 Fixture second' });
  await handle.focus();
  await handle.press('ArrowUp');
  await updatedOptions.getByText('顺序已保存。').waitFor();
  await page.bringToFront();
  await until(async () => (await barNames()).join() === moved.join(), 'Reorder reaches the bar');
  // The saved order survives a reload of the settings page.
  await updatedOptions.bringToFront();
  await updatedOptions.reload();
  const rowNames = () => updatedOptions.locator('.command-row .command-detail strong').allTextContents();
  assert.deepEqual(await rowNames(), moved);

  // Deleting no longer asks first; the toast offers Undo instead.
  await updatedOptions.getByRole('button', { name: '删除 Fixture second' }).click();
  await updatedOptions.getByText('命令已删除。').waitFor();
  assert.deepEqual(await rowNames(), moved.filter(name => name !== 'Fixture second'));
  await updatedOptions.getByRole('button', { name: '撤销' }).click();
  await updatedOptions.getByText('已撤销。').waitFor();
  assert.deepEqual(await rowNames(), moved);

  // Export writes one importable file that keeps the order and the colour.
  const [download] = await Promise.all([
    updatedOptions.waitForEvent('download'),
    updatedOptions.getByRole('button', { name: '导出 JSON' }).click(),
  ]);
  const exported = validateLibrary(JSON.parse(await readFile(await download.path(), 'utf8')));
  const exportedCommands = exported.groups.flatMap(group => group.commands);
  assert.deepEqual(exportedCommands.map(entry => entry.name), moved);
  assert.equal(exportedCommands.find(entry => entry.name === 'Fixture second').color, 'green');

  // A group folds from its label on the bar and the choice survives a reload.
  await page.bringToFront();
  await until(async () => (await barNames()).length === 3, 'All commands visible before folding');
  await click('Reviewed group');
  await until(async () => (await barNames()).length === 0, 'Folding hides the group commands');
  await page.reload();
  await page.locator('#winContainer > [data-sshpad]').waitFor();
  await until(async () => (await nodes()).some(node => node.role?.value === 'button' && node.name?.value === 'Reviewed group 3'), 'Folded group persists');
  assert.equal((await barNames()).length, 0);
  await click('Reviewed group 3');
  await until(async () => (await barNames()).length === 3, 'Unfolding restores the commands');

  // Filtering by group name keeps all commands in the matching group.
  await page.locator('aside[data-sshpad] button[aria-label="筛选快捷命令"]').click();
  await search.waitFor();
  await search.fill('Reviewed group');
  await until(async () => (await barNames()).length === 3, 'Group-name filter keeps all group commands');
  await search.press('Escape');
  assert.equal(await search.isVisible(), false);

  // Dark footer chrome right above the bar is adopted; light surfaces are ignored.
  await page.evaluate(() => {
    document.querySelector('.footer-bar').style.backgroundColor = 'rgb(18, 22, 29)';
  });
  // Reloading the unpacked extension while Luna is already open hot-swaps both
  // the bar and the probe in place without requiring a page refresh.
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const probeGenBefore = await page.evaluate(() => window.__lunaQuickProbeGen);
  await writeFile(manifestPath, JSON.stringify({ ...manifest, version: `${manifest.version}.2` }));
  await browserCDP.send('Extensions.loadUnpacked', { path: extension });
  await until(async () => (await page.evaluate(() => window.__lunaQuickProbeGen)) > probeGenBefore, 'Hot-reloaded probe supersedes previous instance');
  await until(async () => await page.locator('[data-sshpad]').evaluate(
    bar => getComputedStyle(bar).backgroundColor === 'rgb(18, 22, 29)'), 'Hot-reloaded bar adopts Luna footer dark colour');
  assert.equal(await page.locator('[data-sshpad]').count(), 1, 'Only one bar remains after hot-reload');
  assert.equal(await page.locator('[data-sshpad-ui="banner"]').count(), 1, 'Only one host banner remains after hot-reload');
  assert.equal(await page.locator('[data-sshpad-ui="overlay"]').count(), 1, 'Only one terminal overlay remains after hot-reload');
  const beforeHotClick = (await received()).length;
  await click('Fixture date');
  await until(async () => (await received()).length === beforeHotClick + 1, 'Hot-reloaded bar submits without page refresh');

  // ---- Terminal output recording & buffer snapshot ----
  // 1. Fixed directory auto-save via extension-origin OPFS handle in IndexedDB.
  const recordingOptions = await context.newPage();
  await recordingOptions.goto(`chrome-extension://${id}/options.html`);
  const fixedDirSetup = await recordingOptions.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('terminal-logs', { create: true });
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
    return chrome.runtime.sendMessage({ type: 'recording-settings', dirName: dir.name });
  });
  assert.equal(fixedDirSetup.recording.dirName, 'terminal-logs');
  await recordingOptions.reload();
  await recordingOptions.getByText('固定目录：terminal-logs（已授权，停止录制后直接写入）').waitFor();

  await page.bringToFront();
  await click('开始录制终端输出');
  await button('停止录制并保存');
  await page.evaluate(() => {
    const termA = document.querySelector('#ko-A').contentWindow.state.connection.terminal;
    const termB = document.querySelector('#ko-B').contentWindow.state.connection.terminal;
    const utf8 = new TextEncoder().encode('select * from users;\r\n\x1b[32m| 1 | \u4e2d\u6587\u7528\u6237 |\x1b[0m\r\n');
    // Split across a multi-byte Chinese UTF-8 character to verify streaming decode.
    termA.write(utf8.slice(0, 29));
    termA.write(utf8.slice(29));
    window.activate('B');
    termB.write('TAB_B_NOISE_SHOULD_NOT_MIX\r\n');
  });
  await click('停止录制并保存');
  await status('已保存到 terminal-logs/');
  const fixedSaved = await recordingOptions.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('terminal-logs');
    const files = [];
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind === 'file') {
        const file = await handle.getFile();
        files.push({ name, text: await file.text() });
      }
    }
    return files;
  });
  assert.equal(fixedSaved.length, 1);
  assert(fixedSaved[0].name.endsWith('.log'));
  assert.equal(fixedSaved[0].text, 'select * from users;\n| 1 | \u4e2d\u6587\u7528\u6237 |\n');

  // 2. No fixed directory: cancelling picker reveals retry button without losing data.
  await recordingOptions.bringToFront();
  await recordingOptions.getByRole('button', { name: '清除固定目录（每次弹窗选择）' }).click();
  await recordingOptions.getByText('未设置固定目录（停止录制时将弹窗让你选择目录）').waitFor();

  await page.bringToFront();
  await page.getByRole('button', { name: 'Tab A' }).click();
  await page.waitForFunction(() => document.querySelector('#View_A.active'));
  await wait(300);
  await button('开始录制终端输出');
  await click('开始录制终端输出');
  await button('停止录制并保存');
  await page.evaluate(() => {
    document.querySelector('#ko-A').contentWindow.state.connection.terminal.write('tail -f app.log\r\nline-1\r\n');
  });
  await click('停止录制并保存');
  await status('已取消选择目录');
  await button('保存待保存的录制');

  // 3. Auto-stop on SSH disconnect opens save.html popup; pick & remember directory.
  await click('开始录制终端输出');
  await button('停止录制并保存');
  await page.evaluate(() => {
    const conn = document.querySelector('#ko-A').contentWindow.state.connection;
    conn.terminal.write('mysql> show tables;\r\n');
    conn.socket.readyState = WebSocket.CLOSED;
    conn.socket.dispatchEvent(new Event('close'));
  });
  const savePopup = await context.waitForEvent('page', p => p.url().startsWith(`chrome-extension://${id}/save.html`));
  await savePopup.getByText('终端已断开，已保留已录制内容').waitFor();
  const saveWindowType = await savePopup.evaluate(async () => (await chrome.windows.getCurrent()).type);
  assert.equal(saveWindowType, 'normal', 'save.html opens in a regular browser tab rather than a popup window');
  await savePopup.evaluate(() => {
    window.showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory();
      return root.getDirectoryHandle('picked-logs', { create: true });
    };
  });
  await savePopup.getByLabel('记住此次选择的目录为固定保存目录').check();
  await savePopup.getByRole('button', { name: '选择目录并保存' }).click();
  await savePopup.waitForEvent('close');

  // Reconnect Tab A, verify remembered fixed dir works for buffer snapshot export.
  await page.bringToFront();
  await page.evaluate(() => {
    const conn = document.querySelector('#ko-A').contentWindow.state.connection;
    conn.socket.readyState = WebSocket.OPEN;
    document.querySelector('#ko-A').contentWindow.setFixtureBuffer([
      'mysql> select 1;',
      { text: 'long-row-part-1-', isWrapped: false },
      { text: 'part-2   ', isWrapped: true },
      '   ',
    ]);
  });
  await wait(300);
  await button('导出终端缓冲');
  await click('导出终端缓冲');
  await status('已保存到 picked-logs/');
  const pickedSaved = await recordingOptions.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('picked-logs');
    const texts = [];
    for await (const [, handle] of dir.entries()) {
      if (handle.kind === 'file') texts.push(await (await handle.getFile()).text());
    }
    return texts;
  });
  assert.equal(pickedSaved.length, 2);
  assert(pickedSaved.includes('mysql> show tables;\n'));
  assert(pickedSaved.includes('mysql> select 1;\nlong-row-part-1-part-2\n'));

  // 3b. Grant-and-save flow: requestPermission is called synchronously on click
  // without an intervening IndexedDB await, and a stalled permission prompt
  // unlocks fallback buttons instead of permanently freezing the page.
  const seedPending = (saveId, content, filename) => recordingOptions.evaluate(
    ({ saveId, content, filename }) => new Promise((resolve, reject) => {
      const req = indexedDB.open('sshpad-pending-saves', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('saves')) req.result.createObjectStore('saves');
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('saves', 'readwrite');
        tx.objectStore('saves').put({
          id: saveId,
          filename,
          content,
          bytes: new TextEncoder().encode(content).byteLength,
          lines: 1,
          dirName: 'picked-logs',
          needsPermission: true,
          stopReason: 'user',
          truncated: false,
          createdAt: Date.now(),
        }, saveId);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    }),
    { saveId, content, filename },
  );
  await seedPending('grant-sync-test', 'granted via button\n', 'granted-save.log');
  const grantTab = await context.newPage();
  await grantTab.goto(`chrome-extension://${id}/save.html?id=grant-sync-test`);
  const grantBtn = grantTab.getByRole('button', { name: '授权并保存到「picked-logs」' });
  await grantBtn.waitFor();
  await grantTab.evaluate(() => {
    window.__grantCalledSync = false;
    let inClick = false;
    document.addEventListener('click', () => { inClick = true; }, { capture: true });
    document.addEventListener('click', () => { inClick = false; });
    const proto = FileSystemHandle.prototype;
    const orig = proto.requestPermission;
    proto.requestPermission = function (...args) {
      window.__grantCalledSync = inClick;
      return orig.apply(this, args);
    };
  });
  await grantBtn.click();
  assert.equal(await grantTab.evaluate(() => window.__grantCalledSync), true,
    'requestPermission must be called synchronously inside the click handler');
  await grantTab.waitForEvent('close');
  const afterGrant = await recordingOptions.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('picked-logs');
    const fh = await dir.getFileHandle('granted-save.log');
    return (await fh.getFile()).text();
  });
  assert.equal(afterGrant, 'granted via button\n');

  await seedPending('grant-stall-test', 'stalled prompt fallback\n', 'stalled-save.log');
  const stallTab = await context.newPage();
  await stallTab.goto(`chrome-extension://${id}/save.html?id=grant-stall-test`);
  await stallTab.getByRole('button', { name: '授权并保存到「picked-logs」' }).waitFor();
  await stallTab.evaluate(() => {
    FileSystemHandle.prototype.requestPermission = () => new Promise(() => {});
  });
  await stallTab.getByRole('button', { name: '授权并保存到「picked-logs」' }).click();
  await stallTab.getByText('正在等待浏览器授权').waitFor();
  await stallTab.getByText('若浏览器未弹出授权框').waitFor({ timeout: 8000 });
  assert.equal(await stallTab.getByRole('button', { name: '选择目录并保存' }).isDisabled(), false);
  assert.equal(await stallTab.getByRole('button', { name: '直接下载文件' }).isDisabled(), false);
  await stallTab.close();

  // 4. Clear fixed dir and verify save.html direct-download fallback on disconnect.
  await recordingOptions.bringToFront();
  await recordingOptions.getByText('固定目录：picked-logs（已授权，停止录制后直接写入）').waitFor();
  await recordingOptions.getByRole('button', { name: '清除固定目录（每次弹窗选择）' }).click();
  await recordingOptions.getByText('未设置固定目录（停止录制时将弹窗让你选择目录）').waitFor();

  await page.bringToFront();
  await click('开始录制终端输出');
  await button('停止录制并保存');
  await page.evaluate(() => {
    const conn = document.querySelector('#ko-A').contentWindow.state.connection;
    conn.terminal.write('before disconnect\r\n');
    conn.socket.readyState = WebSocket.CLOSED;
    conn.socket.dispatchEvent(new Event('close'));
  });
  const downloadPopup = await context.waitForEvent('page', p => p.url().startsWith(`chrome-extension://${id}/save.html`));
  await downloadPopup.getByText('终端已断开，已保留已录制内容').waitFor();
  const [saveDownload] = await Promise.all([
    downloadPopup.waitForEvent('download'),
    downloadPopup.getByRole('button', { name: '直接下载文件' }).click(),
  ]);
  assert.equal(await readFile(await saveDownload.path(), 'utf8'), 'before disconnect\n');

  // 5. Closing save popup without saving removes the cached pending payload from IndexedDB.
  const pendingCount = () => recordingOptions.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('sshpad-pending-saves', 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('saves')) req.result.createObjectStore('saves');
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('saves', 'readonly');
      const countReq = tx.objectStore('saves').count();
      countReq.onsuccess = () => resolve(countReq.result);
      countReq.onerror = () => reject(countReq.error);
      tx.oncomplete = () => db.close();
    };
    req.onerror = () => reject(req.error);
  }));
  await until(async () => (await pendingCount()) === 0, 'Pending save removed after download');

  await page.bringToFront();
  await page.evaluate(() => {
    const conn = document.querySelector('#ko-A').contentWindow.state.connection;
    conn.socket.readyState = WebSocket.OPEN;
  });
  await wait(300);
  await click('开始录制终端输出');
  await button('停止录制并保存');
  await page.evaluate(() => {
    const conn = document.querySelector('#ko-A').contentWindow.state.connection;
    conn.terminal.write('discard on popup close\r\n');
    conn.socket.readyState = WebSocket.CLOSED;
    conn.socket.dispatchEvent(new Event('close'));
  });
  const dismissedPopup = await context.waitForEvent('page', p => p.url().startsWith(`chrome-extension://${id}/save.html`));
  await dismissedPopup.getByText('终端已断开，已保留已录制内容').waitFor();
  assert.equal(await pendingCount(), 1);
  await dismissedPopup.close();
  await until(async () => (await pendingCount()) === 0, 'Pending save removed when popup closes without saving');

  // ---- Quick Connect palette (fuzzy search, Alt+K in iframe, native zTree connect, tab switch) ----
  await page.bringToFront();
  await page.evaluate(() => {
    document.cookie = 'X-JMS-LUNA-ORG=org-test-1; path=/';
    window.connectedAssets = [];
  });
  await click('快捷连接终端');
  const qcDialog = page.locator('[data-sshpad]').getByRole('dialog', { name: '快捷连接终端' });
  await qcDialog.waitFor();
  const qcInput = page.locator('[data-sshpad]').getByRole('searchbox', { name: '搜索终端资产' });
  await page.locator('[data-sshpad]').getByText('prod-db-01').waitFor();
  assert.equal(lastAssetsOrgHeader, 'org-test-1');

  // Typing "/" inside Quick Connect must NOT steal focus to the bottom command filter.
  await qcInput.fill('prod/');
  assert.equal(await page.evaluate(() => {
    const shadow = document.querySelector('[data-sshpad]').shadowRoot;
    return shadow.activeElement?.className;
  }), 'qc-input');

  // Fuzzy multi-token search + ArrowDown + Enter connects via native AssetTree.onClick.
  await qcInput.fill('prod');
  await page.locator('[data-sshpad]').getByText('prod-db-01').waitFor();
  await page.locator('[data-sshpad]').getByText('Tab B').waitFor();
  await qcInput.press('ArrowDown');
  await qcInput.fill('pddb 15');
  await page.locator('[data-sshpad]').getByText('prod-db-01').waitFor();
  await qcInput.press('Enter');
  await qcDialog.waitFor({ state: 'hidden' });
  await until(async () => (await page.evaluate(() => window.connectedAssets.length)) === 1, 'AssetTree onClick invoked');
  assert.deepEqual(await page.evaluate(() => window.connectedAssets[0]), {
    treeId: 'AssetTree',
    clickFlag: 1,
    id: 'asset-prod-db',
    name: 'prod-db-01',
    isParent: false,
    metaType: 'asset',
    metaDataId: 'asset-prod-db',
  });

  // Pressing Alt+K while focused inside KoKo iframe opens Quick Connect, and recent item moves to top.
  await page.frameLocator('#ko-A').locator('#terminal-input').focus();
  await page.keyboard.press('Alt+k');
  await qcDialog.waitFor();
  const firstOptionText = await page.locator('[data-sshpad]').locator('.qc-item').first().textContent();
  assert(firstOptionText.includes('prod-db-01') && firstOptionText.includes('最近'), 'Recent connected asset promoted to top');

  // Clicking "切换" on an asset matching an open tab activates that tab without triggering AssetTree.onClick.
  await page.locator('[data-sshpad]').getByRole('button', { name: '切换到已打开的 Tab B' }).click();
  await qcDialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('#View_B.active'));
  assert.equal(await page.evaluate(() => window.connectedAssets.length), 1);

  // Disabled assets are refused cleanly, and Escape closes Quick Connect.
  await page.keyboard.press('Alt+k');
  await qcDialog.waitFor();
  await qcInput.fill('disabled');
  await page.locator('[data-sshpad]').getByText('disabled-archive').waitFor();
  await qcInput.press('Enter');
  await status('已禁用，无法连接');
  assert.equal(await page.evaluate(() => window.connectedAssets.length), 1);
  await qcInput.press('Escape');
  await qcDialog.waitFor({ state: 'hidden' });

  // ---- Screen Host Identity: top banner, watermark, border, custom notes, disambiguation ----
  // Currently active tab is Tab B, which matches asset-tab-b (Production / Web, comment "web node").
  await page.setViewportSize({ width: 1280, height: 800 });
  const banner = page.locator('[data-sshpad-ui="banner"]');
  const overlay = page.locator('[data-sshpad-ui="overlay"]');
  await banner.waitFor();
  await overlay.waitFor();
  await until(async () => page.evaluate(() => {
    const b = document.querySelector('[data-sshpad-ui="banner"]')?.shadowRoot;
    const o = document.querySelector('[data-sshpad-ui="overlay"]')?.shadowRoot;
    return b?.querySelector('.hb-bar')?.dataset.tone === 'red' &&
      b?.querySelector('.hb-pill')?.textContent === '生产' &&
      b?.querySelector('.hb-remark')?.textContent === 'web node' &&
      b?.querySelector('.hb-addr')?.textContent === '10.2.2.20' &&
      o?.querySelector('.ov-wm-main')?.textContent === 'Tab B' &&
      o?.querySelector('.ov-wm-sub')?.hidden === true &&
      getComputedStyle(document.querySelector('[data-sshpad-ui="overlay"]')).pointerEvents === 'none';
  }), 'Tab B renders JumpServer remark in banner, red production tone, and clean single-line host watermark');

  // Inline note editor: typing "/" must not trigger command bar search; custom note + tone persist.
  await banner.getByRole('button', { name: '编辑当前主机备注' }).click();
  const noteInput = banner.getByRole('textbox', { name: '本地主机备注' });
  await noteInput.waitFor();
  await noteInput.fill('核心/线上Web节点');
  assert.equal(await page.evaluate(() => {
    const root = document.querySelector('[data-sshpad-ui="banner"]').shadowRoot;
    return root.activeElement?.className;
  }), 'hb-pop-input');
  await banner.getByRole('button', { name: '黄·预发' }).click();
  await banner.getByRole('button', { name: '字体颜色 亮黄' }).click();
  await banner.getByRole('button', { name: '保存', exact: true }).click();
  await until(async () => page.evaluate(() => {
    const b = document.querySelector('[data-sshpad-ui="banner"]')?.shadowRoot;
    const o = document.querySelector('[data-sshpad-ui="overlay"]')?.shadowRoot;
    return b?.querySelector('.hb-bar')?.dataset.tone === 'amber' &&
      b?.querySelector('.hb-bar')?.style.getPropertyValue('--remark-fg') === '#ffd43b' &&
      b?.querySelector('.hb-remark')?.textContent === '核心/线上Web节点' &&
      b?.querySelector('.hb-secondary')?.textContent === '(web node)' &&
      o?.querySelector('.ov-wm')?.style.getPropertyValue('--wm-color') === '#ffd43b' &&
      o?.querySelector('.ov-wm-main')?.textContent === '核心/线上Web节点';
  }), 'Custom local remark, amber tone, and custom font color update banner and watermark immediately');

  // Quick watermark toggle on banner hides watermark and syncs with options page.
  await banner.getByRole('button', { name: '切换终端背景水印' }).click();
  await until(async () => page.evaluate(() => {
    const o = document.querySelector('[data-sshpad-ui="overlay"]')?.shadowRoot;
    return o?.querySelector('.ov-wm')?.hidden === true;
  }), 'Banner toggle hides watermark');

  await recordingOptions.bringToFront();
  await recordingOptions.getByText('核心/线上Web节点').waitFor();
  await recordingOptions.getByText('字体 #ffd43b').waitFor();
  assert.equal(await recordingOptions.locator('#host-display-watermark').isChecked(), false);
  await recordingOptions.locator('#host-display-watermark').check();
  await recordingOptions.locator('#host-wm-content').selectOption('full');
  await recordingOptions.locator('#host-wm-position').selectOption('bottom-right');
  await recordingOptions.locator('#host-wm-opacity').fill('22');
  await recordingOptions.locator('#host-wm-opacity').dispatchEvent('change');
  await recordingOptions.locator('#host-text-color').fill('#38e8ff');
  await recordingOptions.locator('#host-text-color').dispatchEvent('change');

  await page.bringToFront();
  await until(async () => page.evaluate(() => {
    const wm = document.querySelector('[data-sshpad-ui="overlay"]')?.shadowRoot?.querySelector('.ov-wm');
    const sub = wm?.querySelector('.ov-wm-sub');
    // Per-host #ffd43b still overrides global #38e8ff on Tab B, and 'full' mode shows sub-line.
    return wm && !wm.hidden && wm.dataset.pos === 'bottom-right' &&
      wm.style.getPropertyValue('--wm-opacity') === '0.22' &&
      wm.style.getPropertyValue('--wm-color') === '#ffd43b' &&
      sub && !sub.hidden && sub.textContent?.includes('Tab B · 10.2.2.20 · Production / Web');
  }), 'Options page watermark changes push live while per-host font color keeps priority');

  // Deleting custom note in options reverts Tab B to JumpServer remark & falls back to global custom font color.
  await recordingOptions.bringToFront();
  await recordingOptions.getByRole('button', { name: '删除主机备注 Tab B' }).click();
  await recordingOptions.getByText('暂未添加本地自定义备注').waitFor();
  await page.bringToFront();
  await until(async () => page.evaluate(() => {
    const b = document.querySelector('[data-sshpad-ui="banner"]')?.shadowRoot;
    const wm = document.querySelector('[data-sshpad-ui="overlay"]')?.shadowRoot?.querySelector('.ov-wm');
    return b?.querySelector('.hb-bar')?.dataset.tone === 'red' &&
      b?.querySelector('.hb-remark')?.textContent === 'web node' &&
      b?.querySelector('.hb-bar')?.style.getPropertyValue('--remark-fg') === '#38e8ff' &&
      wm?.style.getPropertyValue('--wm-color') === '#38e8ff';
  }), 'Deleting custom note restores JumpServer remark and falls back to global custom font color');

  // Resetting global font color to auto clears inline custom colors.
  await recordingOptions.bringToFront();
  await recordingOptions.locator('#host-text-color-auto').click();
  await page.bringToFront();
  await until(async () => page.evaluate(() => {
    const b = document.querySelector('[data-sshpad-ui="banner"]')?.shadowRoot;
    const wm = document.querySelector('[data-sshpad-ui="overlay"]')?.shadowRoot?.querySelector('.ov-wm');
    return b?.querySelector('.hb-bar')?.style.getPropertyValue('--remark-fg') === '' &&
      wm?.style.getPropertyValue('--wm-color') === '';
  }), 'Resetting global font color restores automatic env color');

  // Ambiguous duplicate asset names refuse to guess; KoKo Pinia runtime asset.id disambiguates cleanly.
  await page.evaluate(() => {
    document.querySelector('#View_A button').textContent = 'dup-host';
    window.activate('A');
  });
  await until(async () => page.evaluate(() => {
    const b = document.querySelector('[data-sshpad-ui="banner"]')?.shadowRoot;
    return b?.querySelector('.hb-state')?.textContent?.includes('重名×2') &&
      b?.querySelector('.hb-remark')?.hidden === true;
  }), 'Ambiguous duplicate asset names warn instead of displaying wrong remark');

  await page.evaluate(() => {
    const conn = document.querySelector('#ko-A').contentWindow.state.connection;
    conn.asset = { id: 'asset-dup-2' };
  });
  await until(async () => page.evaluate(() => {
    const b = document.querySelector('[data-sshpad-ui="banner"]')?.shadowRoot;
    const o = document.querySelector('[data-sshpad-ui="overlay"]')?.shadowRoot;
    return b?.querySelector('.hb-remark')?.textContent === 'cluster beta' &&
      b?.querySelector('.hb-addr')?.textContent === '10.5.0.2' &&
      o?.querySelector('.ov-wm-main')?.textContent === 'cluster beta';
  }), 'KoKo runtime asset.id resolves exact asset among duplicate names');

  // Disconnected session still displays host identity with a disconnected indicator.
  await page.evaluate(() => {
    const conn = document.querySelector('#ko-A').contentWindow.state.connection;
    conn.socket.readyState = WebSocket.CLOSED;
    conn.socket.dispatchEvent(new Event('close'));
  });
  await until(async () => page.evaluate(() => {
    const b = document.querySelector('[data-sshpad-ui="banner"]')?.shadowRoot;
    return b?.querySelector('.hb-state')?.textContent?.includes('已断开') &&
      b?.querySelector('.hb-remark')?.textContent === 'cluster beta';
  }), 'Disconnected terminal preserves host identity banner with disconnected badge');

  assert.deepEqual(pageErrors, []);

  console.log('Chrome MV3 fixture passed: authorization scope, import/diff, order, A/B targeting, single CR, terminal focus for interactive input, split, race, disconnect, permissions, refresh, wrapping, and manual management, bulk delete, legacy settings, independent site groups, color presets and original button labels, group renaming, unpacked extension update, live hot-reload, footer colour adoption, delayed Send String submissions, reordering, undo, export, folding, terminal output recording/dumping, quick-connect terminal palette, and screen host identity/watermark/custom notes.');
} finally {
  await Promise.allSettled(contexts.map(context => context.close()));
  for (const server of servers) server.close();
  await rm(scratch, { recursive: true, force: true });
}