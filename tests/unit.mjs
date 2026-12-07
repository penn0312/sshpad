import assert from 'node:assert/strict';
import { buildCatalog, emptyText, filterCatalog, statusText } from '../extension/catalog.js';
import { applyOrder, exportLibrary, libraryWithEdits, validateLibrary } from '../extension/library.js';
import { credentialHint, hasCredential, redactCommand } from '../extension/sensitive.js';
import {
  buildRecordingFilename,
  cleanTerminalOutput,
  formatBytes,
  formatDuration,
  normalizeRecordingSettings,
  prepareRecordingFile,
  redactOutput,
  sanitizeLabel,
} from '../extension/recording.js';
import {
  buildSyntheticTreeNode,
  filterAssets,
  matchOpenTab,
  normalizeAsset,
  scoreAsset,
  scoreToken,
} from '../extension/quick-connect.js';

const sources = [
  { revision: 'r1', library: { sourceId: 'ops', groups: [
    { id: 'mysql', name: 'MySQL', commands: [
      { id: 'm1', name: '主库写入', command: 'mysql -hdb -u a -phunter2xyz -A' },
      { id: 'm2', name: '只读', command: 'mysql -hdb -u b -A', color: 'blue' },
    ] },
    { id: 'deploy', name: '发布', commands: [
      { id: 'd1', name: '拉取代码', command: 'cd /opt/app && git pull' },
    ] },
  ] } },
  { revision: 'r2', library: { sourceId: 'local', groups: [
    { id: 'g', name: 'Local', commands: [{ id: 'l1', name: 'pwd', command: 'pwd' }] },
  ] } },
];

const catalog = buildCatalog(sources);
assert.equal(catalog.total, 4);
assert.deepEqual(catalog.groups.map(group => group.name), ['MySQL', '发布', 'Local']);
assert.equal(catalog.groups[0].commands[0].sourceId, 'ops');
assert.equal(catalog.groups[0].commands[0].revision, 'r1');
assert.equal(catalog.groups[0].commands[0].groupId, 'mysql');
assert.equal(catalog.groups[0].commands[1].color, 'blue');

// Keys must stay unique across sources that reuse group and command ids.
const colliding = buildCatalog([
  { revision: 'a', library: { sourceId: 'one', groups: [{ id: 'g', name: 'G', commands: [{ id: 'c', name: 'A', command: 'a' }] }] } },
  { revision: 'b', library: { sourceId: 'two', groups: [{ id: 'g', name: 'G', commands: [{ id: 'c', name: 'B', command: 'b' }] }] } },
]);
assert.notEqual(colliding.groups[0].commands[0].key, colliding.groups[1].commands[0].key);

// Case-insensitive over the label, command body, and group name.
assert.deepEqual(filterCatalog(catalog, '拉取').groups.flatMap(g => g.commands.map(c => c.name)), ['拉取代码']);
assert.deepEqual(filterCatalog(catalog, 'GIT PULL').groups.flatMap(g => g.commands.map(c => c.name)), ['拉取代码']);
assert.deepEqual(filterCatalog(catalog, 'mysql').groups.flatMap(g => g.commands.map(c => c.name)), ['主库写入', '只读']);
const byGroup = filterCatalog(catalog, '发布');
assert.deepEqual(byGroup.groups.flatMap(g => g.commands.map(c => c.name)), ['拉取代码']);
assert.equal(byGroup.total, 1);
assert.deepEqual(filterCatalog(catalog, 'Local').groups.flatMap(g => g.commands.map(c => c.name)), ['pwd']);
assert.equal(filterCatalog(catalog, 'zzz').groups.length, 0);
assert.equal(filterCatalog(catalog, '   ').groups.length, 3);

// The status line is single-line and never reflows the bar.
assert.deepEqual(statusText({ feedback: 'x', reason: 'y', loading: true, executing: true }), { level: 'error', text: 'x' });
assert.deepEqual(statusText({ feedback: '已保存', feedbackLevel: 'ok', reason: 'y' }), { level: 'ok', text: '已保存' });
assert.deepEqual(statusText({ saving: true, executing: true }), { level: 'busy', text: '正在保存终端输出…' });
assert.deepEqual(statusText({ reason: '当前标签有分屏。', loading: false, executing: false }), { level: 'error', text: '当前标签有分屏。' });
assert.equal(statusText({ loading: true }).text, '');
assert.equal(statusText({}).text, '');

assert.equal(emptyText({ total: 0, hasSites: true }).includes('命令库设置'), true);
assert.equal(emptyText({ total: 0, hasSites: false }).includes('授权'), true);
assert.equal(emptyText({ total: 3, filtered: true }), '没有匹配的命令。');
assert.equal(emptyText({ total: 3 }), '');

// Credential detection: warn on literal secrets, stay quiet on the safe forms.
const flagged = [
  'mysql -hdb -dbuser -phunter2xyz -A',
  'docker login -u me -psecret123',
  'redis-cli -a 0123456789abcdef0123',
  'curl https://user:pw123456@example.com/x',
  'export DB_PASSWORD=hunter2',
  'MYSQL_PWD=hunter2 mysql -hdb -u a',
  'REDISCLI_AUTH=abcdef123456 redis-cli ping',
  'curl -H "Authorization: Bearer abcdefghijklmnop1234"',
];
const quiet = [
  'pwd', 'pwd && whoami', 'df -h', 'git pull', 'sudo git pull',
  'mysql -hdb -uapp_user -p -A',
  'ssh -p2222 host',
  'ps aux --sort=-%mem | head -18',
  'printf %s local',
];
for (const command of flagged) assert.equal(hasCredential(command), true, command);
for (const command of quiet) assert.equal(hasCredential(command), false, command);

// Redaction must remove the secret and leave the rest of the command intact.
assert.equal(redactCommand('mysql -hdb -dbuser -phunter2xyz -A'), 'mysql -hdb -dbuser -p\u2022\u2022\u2022\u2022\u2022\u2022 -A');
assert.equal(redactCommand('export DB_PASSWORD=hunter2'), 'export DB_PASSWORD=\u2022\u2022\u2022\u2022\u2022\u2022');
assert.equal(redactCommand('curl https://user:pw123456@example.com/x'), 'curl https://user:\u2022\u2022\u2022\u2022\u2022\u2022@example.com/x');
for (const command of flagged) {
  const redacted = redactCommand(command);
  assert.equal(hasCredential(redacted), false, 'redaction must clear the finding: ' + redacted);
}
for (const command of quiet) assert.equal(redactCommand(command), command);

// Saved order wins; unseen items keep their place after the placed ones.
const items = ['a', 'b', 'c', 'd'].map(id => ({ id }));
assert.deepEqual(applyOrder(items, ['c', 'a']).map(item => item.id), ['c', 'a', 'b', 'd']);
assert.deepEqual(applyOrder(items, ['d', 'ghost', 'b', 'c', 'a']).map(item => item.id), ['d', 'b', 'c', 'a']);
assert.equal(applyOrder(items, undefined), items);

const base = {
  library: { version: 1, sourceId: 'ops', groups: [
    { id: 'g1', name: 'One', commands: [{ id: 'a', name: 'A', command: 'a' }, { id: 'b', name: 'B', command: 'b' }] },
    { id: 'g2', name: 'Two', commands: [{ id: 'c', name: 'C', command: 'c', color: 'blue' }] },
  ] },
  revision: 'r1',
};
const ordered = libraryWithEdits({ ...base, order: { groups: ['g2', 'g1'], commands: { g1: ['b', 'a'] } } });
assert.deepEqual(ordered.groups.map(group => group.id), ['g2', 'g1']);
assert.deepEqual(ordered.groups[1].commands.map(entry => entry.id), ['b', 'a']);
// Order survives edits and unrelated groups are untouched.
const edited = libraryWithEdits({
  ...base, order: { commands: { g1: ['b', 'a'] } },
  edits: { a: { groupId: 'g1', groupName: 'One', entry: { id: 'a', name: 'A2', command: 'a2' } } },
});
assert.deepEqual(edited.groups[0].commands.map(entry => entry.name), ['B', 'A2']);

// Export: one importable file with edits, colours and order applied, and ids kept unique across sources.
const colliding2 = {
  ops: { ...base, order: { groups: ['g2', 'g1'] }, colors: { a: 'green' } },
  local: { library: { version: 1, sourceId: 'local', groups: [] }, revision: 'r2',
    edits: { a: { groupId: 'g1', groupName: 'Mine', entry: { id: 'a', name: 'Mine', command: 'echo mine', mode: 'shell' }, imported: false } } },
};
const exported = exportLibrary(colliding2);
assert.deepEqual(exported.groups.map(group => group.name), ['Two', 'One', 'Mine']);
assert.equal(new Set(exported.groups.map(group => group.id)).size, 3);
assert.equal(new Set(exported.groups.flatMap(group => group.commands.map(entry => entry.id))).size, 4);
assert.equal(exported.groups[1].commands[0].color, 'green');
assert.equal(exported.groups[2].commands[0].mode, 'shell');
// The exported file passes the same validation as any import.
assert.deepEqual(validateLibrary(JSON.parse(JSON.stringify(exported))), exported);
assert.deepEqual(exportLibrary({}).groups, []);

// Recording utilities: ANSI stripping, line controls, multi-line redaction and filenames.
assert.equal(
  cleanTerminalOutput('\x1b]0;prod-db\x07\x1b[32m+----+-------+\x1b[0m\r\n| id | name  |\r\n|  1 | \u4e2d\u6587  |\r\n'),
  '+----+-------+\n| id | name  |\n|  1 | \u4e2d\u6587  |\n',
);
assert.equal(cleanTerminalOutput('loading 10%\rloading 100%\nabcd\b\bXY\r\n'), 'loading 100%\nabXY\n');
assert.equal(cleanTerminalOutput('ok   \x1b[K\r\n'), 'ok\n');

const multiSecret = 'mysql -u root -psecret123\nexport API_KEY=supersecret99\nBearer abcdefghijklmnop1234';
const redactedLines = redactOutput(multiSecret).split('\n');
assert.equal(redactedLines.length, 3);
for (const line of redactedLines) assert.equal(hasCredential(line), false, line);

assert.equal(sanitizeLabel('  prod / db:01  '), 'prod-db-01');
assert.equal(sanitizeLabel('///'), 'terminal');
const fixedDate = new Date(2026, 11, 4, 17, 30, 5);
assert.equal(buildRecordingFilename({ label: 'prod db', date: fixedDate }), 'sshpad-prod-db-20261204-173005.log');
assert.equal(formatBytes(512), '512 B');
assert.equal(formatBytes(2048), '2.0 KB');
assert.equal(formatBytes(15 * 1024), '15 KB');
assert.equal(formatBytes(3 * 1024 * 1024), '3.0 MB');
assert.equal(formatDuration(65000), '01:05');
assert.equal(formatDuration(3661000), '1:01:01');

const preparedClean = prepareRecordingFile({
  rawText: '\x1b[31mERR\x1b[0m\r\nexport DB_PASSWORD=hunter2\r\n',
  label: 'db-01',
  settings: { cleanAnsi: true, redactSecrets: true },
  date: fixedDate,
});
assert.equal(preparedClean.filename, 'sshpad-db-01-20261204-173005.log');
assert.equal(preparedClean.content, 'ERR\nexport DB_PASSWORD=\u2022\u2022\u2022\u2022\u2022\u2022\n');
assert.equal(preparedClean.lines, 2);

const preparedRaw = prepareRecordingFile({
  rawText: '\x1b[31mERR\x1b[0m\r\n',
  label: 'db-01',
  settings: { cleanAnsi: false, redactSecrets: false },
  date: fixedDate,
});
assert.equal(preparedRaw.filename, 'sshpad-db-01-20261204-173005.ansi');
assert.equal(preparedRaw.content, '\x1b[31mERR\x1b[0m\r\n');
assert.deepEqual(normalizeRecordingSettings(undefined), { dirName: null, cleanAnsi: true, redactSecrets: false });

// Quick Connect: normalization, multi-token fuzzy scoring, recency & open-tab matching.
const rawProdDb = {
  id: 'uuid-db-1',
  name: 'prod-db-01',
  address: '10.2.1.25',
  platform: { id: 1, name: 'Linux' },
  type: { value: 'linux', label: 'Linux' },
  category: { value: 'host', label: 'Host' },
  nodes: [{ id: 'n1', name: 'Production / Core' }],
  comment: 'primary mysql master',
  org_id: 'org-1',
  org_name: 'Default',
  is_active: true,
  connectivity: { value: 'ok', label: 'OK' },
};
const normDb = normalizeAsset(rawProdDb);
assert.equal(normDb.id, 'uuid-db-1');
assert.equal(normDb.platform, 'Linux');
assert.equal(normDb.platformType, 'linux');
assert.deepEqual(normDb.nodes, ['Production / Core']);
assert.equal(normalizeAsset({ name: 'missing-id' }), null);

assert(scoreToken('prod', 'prod-db-01') > scoreToken('db', 'prod-db-01'));
assert(scoreToken('db', 'prod-db-01') > scoreToken('pddb', 'prod-db-01'));
assert.equal(scoreToken('xyz', 'prod-db-01'), 0);

const assetPool = [
  normDb,
  normalizeAsset({
    id: 'uuid-web-1',
    name: 'web-1',
    address: '10.2.2.10',
    nodes: [{ id: 'n2', name: 'Production / Web' }],
    comment: 'frontend',
    is_active: true,
  }),
  normalizeAsset({
    id: 'uuid-web-10',
    name: 'web-10',
    address: '10.2.2.11',
    nodes: [{ id: 'n2', name: 'Production / Web' }],
    comment: 'frontend',
    is_active: true,
  }),
  normalizeAsset({
    id: 'uuid-off-1',
    name: 'prod-db-legacy',
    address: '10.2.1.99',
    nodes: [{ id: 'n3', name: 'Archive' }],
    comment: 'disabled',
    is_active: false,
  }),
];

assert.deepEqual(
  filterAssets(assetPool, '', { recentIds: ['uuid-web-10', 'uuid-db-1'] }).map(a => a.id),
  ['uuid-web-10', 'uuid-db-1', 'uuid-web-1', 'uuid-off-1'],
);
assert.deepEqual(
  filterAssets(assetPool, 'prod 10.2.1').map(a => a.id),
  ['uuid-db-1', 'uuid-off-1'],
);
assert.deepEqual(
  filterAssets(assetPool, 'pddb 25').map(a => a.id),
  ['uuid-db-1'],
);
assert.equal(scoreAsset(normDb, 'prod db') > scoreAsset(assetPool[3], 'prod db'), true);

const synthetic = buildSyntheticTreeNode(normDb);
assert.equal(synthetic.id, 'uuid-db-1');
assert.equal(synthetic.isParent, false);
assert.equal(synthetic.meta.type, 'asset');
assert.equal(synthetic.meta.data.id, 'uuid-db-1');
assert.equal(synthetic.meta.data.platform_type, 'linux');

const openTabs = [
  { tabId: 'View_A', label: 'web-1', active: true },
  { tabId: 'View_B', label: 'prod-db-01', active: false },
];
assert.equal(matchOpenTab(assetPool[1], openTabs)?.tabId, 'View_A');
assert.equal(matchOpenTab(assetPool[2], openTabs), null);

console.log('Unit checks passed: catalog, filtering, status, empty states, credential detection and redaction, ordering, export, recording utilities, and quick-connect.');