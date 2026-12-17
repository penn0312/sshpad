// Pure helpers for resolving the active JumpServer SSH host, matching
// environment risk tones, normalizing host display settings/notes, and
// building the screen presentation (top banner + terminal watermark + border).
// The display/matching rules used in bar.js and probe.js mirror this module so
// content scripts remain import-free while unit tests exercise the exact logic.

export const HOST_TONES = Object.freeze(['auto', 'default', 'red', 'amber', 'green', 'blue', 'purple']);
export const WATERMARK_POSITIONS = Object.freeze(['center', 'bottom-right', 'top-right']);
export const WATERMARK_SIZES = Object.freeze(['small', 'medium', 'large']);
export const WATERMARK_CONTENTS = Object.freeze(['name', 'remark', 'full']);
export const MAX_HOST_NOTE_LENGTH = 300;
export const MAX_HOST_NOTES = 500;

export const DEFAULT_HOST_DISPLAY_SETTINGS = Object.freeze({
  enabled: true,
  showBanner: true,
  showWatermark: true,
  showBorder: true,
  watermarkContent: 'name',
  watermarkPosition: 'center',
  watermarkOpacity: 14,
  watermarkSize: 'medium',
  autoColorByEnv: true,
  textColor: '',
});

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function normalizeHexColor(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed.toLowerCase();
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return '';
}

export function normalizeHostDisplaySettings(value) {
  const rawOpacity = Number(value?.watermarkOpacity);
  const watermarkOpacity = Number.isFinite(rawOpacity)
    ? Math.min(35, Math.max(6, Math.round(rawOpacity)))
    : DEFAULT_HOST_DISPLAY_SETTINGS.watermarkOpacity;
  const watermarkContent = WATERMARK_CONTENTS.includes(value?.watermarkContent)
    ? value.watermarkContent
    : DEFAULT_HOST_DISPLAY_SETTINGS.watermarkContent;
  const watermarkPosition = WATERMARK_POSITIONS.includes(value?.watermarkPosition)
    ? value.watermarkPosition
    : DEFAULT_HOST_DISPLAY_SETTINGS.watermarkPosition;
  const watermarkSize = WATERMARK_SIZES.includes(value?.watermarkSize)
    ? value.watermarkSize
    : DEFAULT_HOST_DISPLAY_SETTINGS.watermarkSize;
  return {
    enabled: value?.enabled !== false,
    showBanner: value?.showBanner !== false,
    showWatermark: value?.showWatermark !== false,
    showBorder: value?.showBorder !== false,
    watermarkContent,
    watermarkPosition,
    watermarkOpacity,
    watermarkSize,
    autoColorByEnv: value?.autoColorByEnv !== false,
    textColor: normalizeHexColor(value?.textColor),
  };
}

export function cleanTabLabel(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:\s*[×✕✖╳])+$/u, '')
    .trim();
}

export function sanitizeHostNoteText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_HOST_NOTE_LENGTH);
}

export function hostNoteKey(origin, { assetId = '', name = '' } = {}) {
  const cleanOrigin = typeof origin === 'string' ? origin.trim() : '';
  if (!cleanOrigin) return null;
  const cleanId = typeof assetId === 'string' ? assetId.trim() : '';
  if (cleanId) return `${cleanOrigin}::id:${cleanId}`;
  const cleanName = cleanTabLabel(name);
  if (cleanName) return `${cleanOrigin}::name:${cleanName}`;
  return null;
}

export function normalizeHostNote(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const origin = typeof raw.origin === 'string' ? raw.origin.trim() : '';
  const assetId = typeof raw.assetId === 'string' && raw.assetId.trim() ? raw.assetId.trim().slice(0, 128) : null;
  const assetName = cleanTabLabel(String(raw.assetName || raw.name || '')).slice(0, 200);
  const address = typeof raw.address === 'string' ? raw.address.trim().slice(0, 128) : '';
  const key = (typeof raw.key === 'string' && raw.key.startsWith(`${origin}::`))
    ? raw.key
    : hostNoteKey(origin, { assetId: assetId || '', name: assetName });
  if (!origin || !key || RESERVED_KEYS.has(key)) return null;
  const note = sanitizeHostNoteText(String(raw.note ?? ''));
  const tone = HOST_TONES.includes(raw.tone) ? raw.tone : 'auto';
  const textColor = normalizeHexColor(raw.textColor);
  if (!note && tone === 'auto' && !textColor) return null;
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now();
  return {
    key,
    origin,
    assetId,
    assetName: assetName || address || assetId || 'SSH',
    address,
    note,
    tone,
    textColor,
    updatedAt,
  };
}

export function normalizeHostNotes(rawMap) {
  const out = {};
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
  for (const [key, value] of Object.entries(rawMap)) {
    if (RESERVED_KEYS.has(key)) continue;
    const normalized = normalizeHostNote({ ...value, key: value?.key || key });
    if (!normalized || RESERVED_KEYS.has(normalized.key)) continue;
    out[normalized.key] = normalized;
  }
  return out;
}

export function notesForOrigin(notes, origin) {
  const out = {};
  if (!notes || typeof notes !== 'object' || !origin) return out;
  for (const [key, value] of Object.entries(notes)) {
    if (RESERVED_KEYS.has(key)) continue;
    if (value?.origin === origin) out[key] = value;
  }
  return out;
}

export function upsertHostNote(existingNotes, payload) {
  const next = { ...normalizeHostNotes(existingNotes) };
  const origin = typeof payload?.origin === 'string' ? payload.origin.trim() : '';
  const assetId = typeof payload?.assetId === 'string' ? payload.assetId.trim() : '';
  const name = cleanTabLabel(String(payload?.assetName || payload?.name || ''));
  const key = (typeof payload?.key === 'string' && origin && payload.key.startsWith(`${origin}::`))
    ? payload.key
    : hostNoteKey(origin, { assetId, name });
  if (!key || RESERVED_KEYS.has(key)) {
    throw new Error('无法确定当前主机标识，无法保存备注。');
  }

  const note = sanitizeHostNoteText(String(payload?.note ?? ''));
  const tone = HOST_TONES.includes(payload?.tone) ? payload.tone : 'auto';
  const textColor = normalizeHexColor(payload?.textColor);

  if (!note && tone === 'auto' && !textColor) {
    delete next[key];
    return next;
  }

  if (!Object.hasOwn(next, key) && Object.keys(next).length >= MAX_HOST_NOTES) {
    throw new Error(`本地主机备注已达上限（${MAX_HOST_NOTES} 条），请先在设置页清理旧备注。`);
  }

  next[key] = {
    key,
    origin,
    assetId: assetId || null,
    assetName: name || String(payload?.address || '').trim() || assetId || 'SSH',
    address: typeof payload?.address === 'string' ? payload.address.trim().slice(0, 128) : '',
    note,
    tone,
    textColor,
    updatedAt: Date.now(),
  };
  return next;
}

export function deleteHostNote(existingNotes, key) {
  const next = { ...normalizeHostNotes(existingNotes) };
  if (typeof key === 'string' && !RESERVED_KEYS.has(key)) delete next[key];
  return next;
}

export function findHostNote(notes, origin, host) {
  if (!notes || typeof notes !== 'object' || !origin || !host) return null;
  const assetId = host.asset?.id || host.runtimeAssetId || '';
  if (assetId) {
    const byId = notes[hostNoteKey(origin, { assetId })];
    if (byId) return byId;
  }
  const names = [host.asset?.name, host.label, host.tabTitle]
    .map(value => cleanTabLabel(String(value || '')))
    .filter(Boolean);
  for (const name of names) {
    const byName = notes[hostNoteKey(origin, { name })];
    if (byName) return byName;
  }
  return null;
}

function parseCompoundTabLabel(label) {
  // Common Luna tab patterns: "prod-db-01 (10.2.1.15)" or "root@prod-db-01"
  const paren = /^(.+?)\s*\(([^()]+)\)$/.exec(label);
  if (paren) return { name: cleanTabLabel(paren[1]), hint: paren[2].trim() };
  const at = /^[^\s@]+@(.+)$/.exec(label);
  if (at) return { name: cleanTabLabel(at[1]), hint: '' };
  return null;
}

export function resolveAssetFromPool({
  label = '',
  tabTitle = '',
  runtimeAssetId = '',
  runtimeAddress = '',
  assets = [],
} = {}) {
  const pool = Array.isArray(assets) ? assets.filter(item => item && item.id) : [];
  const cleanId = typeof runtimeAssetId === 'string' ? runtimeAssetId.trim() : '';
  const cleanAddr = typeof runtimeAddress === 'string' ? runtimeAddress.trim() : '';

  if (cleanId) {
    const byId = pool.find(item => item.id === cleanId);
    if (byId) return { status: 'exact', asset: byId, ambiguousCount: 0 };
  }

  const candidates = [];
  for (const raw of [tabTitle, label]) {
    const cleaned = cleanTabLabel(String(raw || ''));
    if (cleaned && !candidates.includes(cleaned)) candidates.push(cleaned);
  }
  if (!candidates.length || !pool.length) {
    return { status: 'unmatched', asset: null, ambiguousCount: 0 };
  }

  const narrowByAddress = (matches, addrHint) => {
    const targetAddr = (addrHint || cleanAddr || '').toLowerCase();
    if (!targetAddr) return matches;
    const narrowed = matches.filter(item => String(item.address || '').trim().toLowerCase() === targetAddr);
    return narrowed.length ? narrowed : matches;
  };

  for (const cand of candidates) {
    const exactName = pool.filter(item => cleanTabLabel(String(item.name || '')) === cand);
    if (exactName.length === 1) return { status: 'matched', asset: exactName[0], ambiguousCount: 0 };
    if (exactName.length > 1) {
      const narrowed = narrowByAddress(exactName, '');
      if (narrowed.length === 1) return { status: 'matched', asset: narrowed[0], ambiguousCount: 0 };
      return { status: 'ambiguous', asset: null, ambiguousCount: narrowed.length };
    }
  }

  for (const cand of candidates) {
    const lower = cand.toLowerCase();
    const exactAddr = pool.filter(item => String(item.address || '').trim().toLowerCase() === lower);
    if (exactAddr.length === 1) return { status: 'matched', asset: exactAddr[0], ambiguousCount: 0 };
    if (exactAddr.length > 1) return { status: 'ambiguous', asset: null, ambiguousCount: exactAddr.length };
  }

  for (const cand of candidates) {
    const parsed = parseCompoundTabLabel(cand);
    if (!parsed || !parsed.name) continue;
    const matches = pool.filter(item => cleanTabLabel(String(item.name || '')) === parsed.name);
    if (matches.length === 1) return { status: 'matched', asset: matches[0], ambiguousCount: 0 };
    if (matches.length > 1) {
      const narrowed = narrowByAddress(matches, parsed.hint);
      if (narrowed.length === 1) return { status: 'matched', asset: narrowed[0], ambiguousCount: 0 };
      return { status: 'ambiguous', asset: null, ambiguousCount: narrowed.length };
    }
  }

  return { status: 'unmatched', asset: null, ambiguousCount: 0 };
}

const PREPROD_RE = /(?:^|[^a-z])(pre[-_ ]?prod|preprod)(?=[^a-z]|$)/i;
const PREPROD_CJK_RE = /准生产/;
const PROD_PRIMARY_RE = /(?:^|[^a-z])(prod|prd|production|online)(?=[^a-z]|$)/i;
const PROD_CJK_RE = /生产|线上|正式/;
const STAGING_RE = /(?:^|[^a-z])(staging|stage|stg|uat|canary|gray|grey|beta)(?=[^a-z]|$)/i;
const STAGING_CJK_RE = /预发|灰度|演练|仿真|压测/;
const DEV_TEST_RE = /(?:^|[^a-z])(dev|develop|development|test|testing|tst|qa|sandbox|local|demo)(?=[^a-z]|$)/i;
const DEV_TEST_CJK_RE = /测试|开发|联调|沙箱|本地|实验/;
const PROD_SECONDARY_RE = /(?:^|[^a-z])(master|primary)(?=[^a-z]|$)/i;
const PROD_SECONDARY_CJK_RE = /主库|核心|支付|交易/;
const INFRA_RE = /(?:^|[^a-z])(ops|infra|monitor|observability|bastion|jump|jenkins|gitlab)(?=[^a-z]|$)/i;
const INFRA_CJK_RE = /运维|监控|跳板|堡垒/;

const MANUAL_TONE_LABELS = Object.freeze({
  red: '高危',
  amber: '警示',
  green: '测试',
  blue: '运维',
  purple: '标记',
  default: 'SSH',
});

export function detectHostTone({ name = '', comment = '', note = '', nodes = [], orgName = '' } = {}) {
  const text = [
    note,
    comment,
    Array.isArray(nodes) ? nodes.join(' ') : String(nodes || ''),
    name,
    orgName,
  ].filter(Boolean).join(' ');

  if (!text) return { tone: 'default', envLabel: 'SSH' };
  // Check pre-prod before generic prod so "pre-prod" maps to amber instead of red.
  if (PREPROD_RE.test(text) || PREPROD_CJK_RE.test(text)) {
    return { tone: 'amber', envLabel: '预发' };
  }
  if (PROD_PRIMARY_RE.test(text) || PROD_CJK_RE.test(text)) {
    return { tone: 'red', envLabel: '生产' };
  }
  if (STAGING_RE.test(text) || STAGING_CJK_RE.test(text)) {
    return { tone: 'amber', envLabel: '预发' };
  }
  if (DEV_TEST_RE.test(text) || DEV_TEST_CJK_RE.test(text)) {
    return { tone: 'green', envLabel: '测试' };
  }
  if (PROD_SECONDARY_RE.test(text) || PROD_SECONDARY_CJK_RE.test(text)) {
    return { tone: 'red', envLabel: '生产' };
  }
  if (INFRA_RE.test(text) || INFRA_CJK_RE.test(text)) {
    return { tone: 'blue', envLabel: '运维' };
  }
  return { tone: 'default', envLabel: 'SSH' };
}

export function buildHostPresentation({ host, settings, notes, origin } = {}) {
  const opts = normalizeHostDisplaySettings(settings);
  if (!opts.enabled || !host || !host.active) {
    return { visible: false };
  }

  const asset = host.asset || null;
  const noteRecord = findHostNote(notes, origin, host);
  const hostName = cleanTabLabel(String(asset?.name || host.label || host.tabTitle || '')) || 'SSH';
  const address = String(asset?.address || host.runtimeAddress || '').trim();
  const nodes = Array.isArray(asset?.nodes) ? asset.nodes.filter(Boolean) : [];
  const nodesText = nodes.join(' / ');
  const jumpComment = sanitizeHostNoteText(String(asset?.comment || host.runtimeComment || ''));
  const customNote = noteRecord?.note || '';

  const primaryRemark = customNote || jumpComment;
  const secondaryRemark = customNote && jumpComment && customNote !== jumpComment ? jumpComment : '';

  let tone = 'default';
  let envLabel = 'SSH';
  if (noteRecord && noteRecord.tone && noteRecord.tone !== 'auto') {
    tone = noteRecord.tone;
    envLabel = MANUAL_TONE_LABELS[tone] || 'SSH';
  } else if (opts.autoColorByEnv) {
    const detected = detectHostTone({
      name: hostName,
      comment: jumpComment,
      note: customNote,
      nodes,
      orgName: asset?.orgName || '',
    });
    tone = detected.tone;
    envLabel = detected.envLabel;
  }

  const connected = host.connected !== false;
  const splitCount = Math.max(0, Number(host.splitCount) || 0);
  const matchStatus = host.matchStatus || (asset ? 'matched' : 'unmatched');
  const ambiguousCount = Math.max(0, Number(host.ambiguousCount) || 0);

  let watermarkMain = customNote || hostName;
  let watermarkSub = '';
  if (opts.watermarkContent === 'remark') {
    watermarkMain = primaryRemark || hostName;
    watermarkSub = primaryRemark && primaryRemark !== hostName ? hostName : '';
  } else if (opts.watermarkContent === 'full') {
    watermarkMain = primaryRemark || hostName;
    const subParts = [];
    if (primaryRemark) subParts.push(hostName);
    if (address && address !== watermarkMain && !hostName.includes(address)) subParts.push(address);
    if (nodesText) subParts.push(nodesText);
    if (splitCount > 1) subParts.push('分屏');
    if (!connected) subParts.push('已断开');
    watermarkSub = subParts.join(' · ');
  }

  return {
    visible: true,
    tone,
    envLabel,
    textColor: noteRecord?.textColor || opts.textColor || '',
    hostName,
    address,
    nodesText,
    jumpComment,
    customNote,
    primaryRemark,
    secondaryRemark,
    watermarkMain,
    watermarkSub,
    connected,
    splitCount,
    matchStatus,
    ambiguousCount,
    noteRecord,
    noteKeyTarget: {
      assetId: asset?.id || host.runtimeAssetId || '',
      name: hostName,
      address,
    },
  };
}
