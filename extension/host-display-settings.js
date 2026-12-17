import {
  DEFAULT_HOST_DISPLAY_SETTINGS,
  normalizeHexColor,
  normalizeHostDisplaySettings,
  normalizeHostNotes,
} from './host-identity.js';

const view = id => document.getElementById(id);

const TONE_META = {
  auto: { label: '自动识别', color: 'default' },
  default: { label: '默认', color: 'default' },
  red: { label: '红色·高危', color: 'red' },
  amber: { label: '琥珀·警示', color: 'amber' },
  green: { label: '绿色·测试', color: 'green' },
  blue: { label: '蓝色·运维', color: 'blue' },
  purple: { label: '紫色·标记', color: 'purple' },
};

const FONT_COLOR_PRESETS = [
  ['#ffffff', '纯白'],
  ['#ff6b72', '亮红'],
  ['#ffd43b', '亮黄'],
  ['#52e09b', '亮绿'],
  ['#38e8ff', '亮青'],
  ['#66b2ff', '亮蓝'],
  ['#cfa8ff', '亮紫'],
  ['#ff9b42', '亮橙'],
];

export function setupHostDisplay(request) {
  let settings = { ...DEFAULT_HOST_DISPLAY_SETTINGS };
  let notes = {};

  const swatchesContainer = view('host-text-color-swatches');
  const swatchButtons = new Map();
  for (const [hex, label] of FONT_COLOR_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'host-swatch';
    btn.style.setProperty('--sw', hex);
    btn.title = `${label} (${hex})`;
    btn.setAttribute('aria-label', `字体颜色 ${label}`);
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => savePatch({ textColor: hex }));
    swatchButtons.set(hex, btn);
    swatchesContainer.append(btn);
  }

  function renderSettings() {
    const enabled = settings.enabled !== false;
    view('host-display-enabled').checked = enabled;
    view('host-display-banner').checked = settings.showBanner !== false;
    view('host-display-watermark').checked = settings.showWatermark !== false;
    view('host-display-border').checked = settings.showBorder !== false;
    view('host-display-autocolor').checked = settings.autoColorByEnv !== false;

    for (const id of ['host-display-banner', 'host-display-watermark', 'host-display-border', 'host-display-autocolor']) {
      view(id).disabled = !enabled;
    }

    const wmDisabled = !enabled || settings.showWatermark === false;
    view('host-wm-content').value = settings.watermarkContent;
    view('host-wm-content').disabled = wmDisabled;
    view('host-wm-position').value = settings.watermarkPosition;
    view('host-wm-position').disabled = wmDisabled;
    view('host-wm-size').value = settings.watermarkSize;
    view('host-wm-size').disabled = wmDisabled;
    view('host-wm-opacity').value = String(settings.watermarkOpacity);
    view('host-wm-opacity').disabled = wmDisabled;
    view('host-wm-opacity-value').textContent = `${settings.watermarkOpacity}%`;

    const customColor = normalizeHexColor(settings.textColor);
    const autoBtn = view('host-text-color-auto');
    const colorInput = view('host-text-color');
    const colorValue = view('host-text-color-value');
    autoBtn.disabled = !enabled;
    autoBtn.setAttribute('aria-pressed', customColor ? 'false' : 'true');
    colorInput.disabled = !enabled;
    if (customColor) {
      colorInput.value = customColor;
      colorValue.textContent = customColor;
      colorValue.style.color = customColor;
    } else {
      colorValue.textContent = '跟随环境色';
      colorValue.style.color = '';
    }
    for (const [hex, btn] of swatchButtons) {
      btn.disabled = !enabled;
      btn.setAttribute('aria-pressed', hex === customColor ? 'true' : 'false');
    }

    const preview = view('host-display-preview');
    const previewBanner = view('host-preview-banner');
    const previewRemark = previewBanner.querySelector('.hp-remark');
    const previewBorder = view('host-preview-border');
    const previewWm = view('host-preview-wm');
    const previewTone = settings.autoColorByEnv !== false ? 'red' : 'default';
    preview.dataset.disabled = String(!enabled);
    previewBanner.hidden = !enabled || settings.showBanner === false;
    previewBanner.dataset.tone = previewTone;
    if (previewRemark) {
      if (customColor) previewRemark.style.color = customColor;
      else previewRemark.style.removeProperty('color');
    }
    previewBorder.hidden = !enabled || settings.showBorder === false;
    previewBorder.dataset.tone = previewTone;
    previewWm.hidden = !enabled || settings.showWatermark === false;
    previewWm.dataset.tone = previewTone;
    previewWm.dataset.pos = settings.watermarkPosition;
    previewWm.dataset.size = settings.watermarkSize;
    previewWm.style.setProperty('--wm-opacity', String(settings.watermarkOpacity / 100));
    if (customColor) previewWm.style.color = customColor;
    else previewWm.style.removeProperty('color');
    const previewWmMain = previewWm.querySelector('.hp-wm-main');
    const previewWmSub = previewWm.querySelector('.hp-wm-sub');
    if (previewWmMain && previewWmSub) {
      if (settings.watermarkContent === 'name') {
        previewWmMain.textContent = 'prod-db-01';
        previewWmSub.textContent = '';
        previewWmSub.hidden = true;
      } else if (settings.watermarkContent === 'remark') {
        previewWmMain.textContent = '核心支付主库 MySQL 8.0';
        previewWmSub.textContent = 'prod-db-01';
        previewWmSub.hidden = false;
      } else {
        previewWmMain.textContent = '核心支付主库 MySQL 8.0';
        previewWmSub.textContent = 'prod-db-01 · 10.24.8.20 · Production / MySQL';
        previewWmSub.hidden = false;
      }
    }
  }

  function renderNotes() {
    const list = view('host-notes-list');
    const empty = view('host-notes-empty');
    const entries = Object.values(notes).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (!entries.length) {
      list.replaceChildren();
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    const frag = document.createDocumentFragment();
    for (const entry of entries) {
      const row = document.createElement('li');
      row.className = 'host-note-row';

      const detail = document.createElement('div');
      detail.className = 'host-note-detail';

      const head = document.createElement('div');
      head.className = 'host-note-head';
      const toneMeta = TONE_META[entry.tone] || TONE_META.auto;
      const badge = document.createElement('span');
      badge.className = 'color-badge';
      badge.dataset.color = toneMeta.color;
      badge.textContent = toneMeta.label;
      const name = document.createElement('strong');
      name.textContent = entry.assetName;
      head.append(badge, name);
      if (entry.address && entry.address !== entry.assetName) {
        const addr = document.createElement('code');
        addr.textContent = entry.address;
        head.append(addr);
      }
      if (entry.textColor) {
        const chip = document.createElement('span');
        chip.className = 'host-note-color-chip';
        chip.style.setProperty('--note-fg', entry.textColor);
        chip.textContent = `字体 ${entry.textColor}`;
        head.append(chip);
      }
      const origin = document.createElement('small');
      origin.textContent = entry.origin;
      head.append(origin);
      detail.append(head);

      if (entry.note) {
        const text = document.createElement('p');
        text.className = 'host-note-text';
        text.textContent = entry.note;
        detail.append(text);
      }

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'secondary danger';
      remove.textContent = '删除';
      remove.setAttribute('aria-label', `删除主机备注 ${entry.assetName}`);
      remove.addEventListener('click', async () => {
        remove.disabled = true;
        view('host-display-status').textContent = '';
        try {
          const result = await request({ type: 'delete-host-note', key: entry.key });
          notes = normalizeHostNotes(result.hostNotes);
          renderNotes();
          view('host-display-status').textContent = `已删除「${entry.assetName}」的本地备注。`;
        } catch (error) {
          view('host-display-status').textContent = error.message;
          remove.disabled = false;
        }
      });

      row.append(detail, remove);
      frag.append(row);
    }
    list.replaceChildren(frag);
  }

  async function savePatch(patch) {
    view('host-display-status').textContent = '';
    try {
      const result = await request({ type: 'host-display-settings', ...patch });
      settings = normalizeHostDisplaySettings(result.hostDisplay);
      renderSettings();
    } catch (error) {
      view('host-display-status').textContent = error.message;
    }
  }

  view('host-display-enabled').addEventListener('change', event => savePatch({ enabled: event.target.checked }));
  view('host-display-banner').addEventListener('change', event => savePatch({ showBanner: event.target.checked }));
  view('host-display-watermark').addEventListener('change', event => savePatch({ showWatermark: event.target.checked }));
  view('host-display-border').addEventListener('change', event => savePatch({ showBorder: event.target.checked }));
  view('host-display-autocolor').addEventListener('change', event => savePatch({ autoColorByEnv: event.target.checked }));
  view('host-wm-content').addEventListener('change', event => savePatch({ watermarkContent: event.target.value }));
  view('host-wm-position').addEventListener('change', event => savePatch({ watermarkPosition: event.target.value }));
  view('host-wm-size').addEventListener('change', event => savePatch({ watermarkSize: event.target.value }));
  view('host-wm-opacity').addEventListener('input', event => {
    const val = Number(event.target.value);
    settings = normalizeHostDisplaySettings({ ...settings, watermarkOpacity: val });
    renderSettings();
  });
  view('host-wm-opacity').addEventListener('change', event => savePatch({ watermarkOpacity: Number(event.target.value) }));
  view('host-text-color-auto').addEventListener('click', () => savePatch({ textColor: '' }));
  view('host-text-color').addEventListener('input', event => {
    settings = normalizeHostDisplaySettings({ ...settings, textColor: event.target.value });
    renderSettings();
  });
  view('host-text-color').addEventListener('change', event => savePatch({ textColor: event.target.value }));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.hostDisplaySettings?.newValue) {
      settings = normalizeHostDisplaySettings(changes.hostDisplaySettings.newValue);
      renderSettings();
    }
    if (changes.hostNotes) {
      notes = normalizeHostNotes(changes.hostNotes.newValue);
      renderNotes();
    }
  });

  return {
    showHostDisplay(nextSettings, nextNotes) {
      if (nextSettings) settings = normalizeHostDisplaySettings(nextSettings);
      if (nextNotes) notes = normalizeHostNotes(nextNotes);
      renderSettings();
      renderNotes();
    },
  };
}
