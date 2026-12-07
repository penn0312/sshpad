// Pure helpers for normalizing, fuzzy-searching, and connecting JumpServer assets.
// The logic in bar.js mirrors the scoring/filtering rules here so the content
// script can remain import-free while unit tests exercise the exact algorithm.

export function normalizeAsset(raw) {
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

export function scoreToken(token, text) {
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

export function scoreAsset(asset, query, recentRankMap = new Map()) {
  if (!asset) return 0;
  const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const recentRank = recentRankMap.get(asset.id);
  if (!tokens.length) {
    if (recentRank !== undefined) return 1000 - recentRank;
    return asset.isActive === false ? 1 : 10;
  }

  const fields = [
    [asset.name, 1.4],
    [asset.address, 1.3],
    [Array.isArray(asset.nodes) ? asset.nodes.join(' ') : '', 0.9],
    [asset.comment, 0.8],
    [asset.platform || asset.typeLabel || '', 0.6],
  ];

  let total = 0;
  for (const token of tokens) {
    let best = 0;
    for (const [value, weight] of fields) {
      if (!value) continue;
      const score = scoreToken(token, value) * weight;
      if (score > best) best = score;
    }
    if (best <= 0) return 0;
    total += best;
  }

  if (recentRank !== undefined) total += 15;
  if (asset.isActive === false) total = Math.max(1, total - 40);
  return total;
}

export function filterAssets(assets, query, { recentIds = [], limit = 50 } = {}) {
  const recentRankMap = new Map();
  recentIds.forEach((id, index) => {
    if (id && !recentRankMap.has(id)) recentRankMap.set(id, index);
  });

  const scored = [];
  for (const asset of assets || []) {
    const score = scoreAsset(asset, query, recentRankMap);
    if (score <= 0) continue;
    const rank = recentRankMap.get(asset.id);
    scored.push({
      asset,
      score,
      rank: rank === undefined ? Number.MAX_SAFE_INTEGER : rank,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.rank !== b.rank) return a.rank - b.rank;
    return String(a.asset.name || '').localeCompare(String(b.asset.name || ''));
  });

  return scored.slice(0, limit).map(item => item.asset);
}

export function buildSyntheticTreeNode(asset) {
  return {
    id: asset.id,
    name: asset.name || '',
    title: asset.address || asset.name || '',
    isParent: false,
    chkDisabled: asset.isActive === false,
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
}

export function matchOpenTab(asset, openTabs) {
  if (!asset || !Array.isArray(openTabs) || !openTabs.length) return null;
  const target = String(asset.name || '').replace(/\s+/g, ' ').trim();
  if (!target) return null;
  for (const tab of openTabs) {
    if (!tab) continue;
    const label = String(tab.label || '').replace(/\s+/g, ' ').trim();
    if (label && label === target) return tab;
  }
  return null;
}
