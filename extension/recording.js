import { redactCommand } from './sensitive.js';

export const MAX_RECORDING_BYTES = 50 * 1024 * 1024;
export const DEFAULT_RECORDING_SETTINGS = Object.freeze({
  dirName: null,
  cleanAnsi: true,
  redactSecrets: false,
});

export function normalizeRecordingSettings(value) {
  const dirName = typeof value?.dirName === 'string' && value.dirName.trim()
    ? value.dirName.trim().slice(0, 255)
    : null;
  return {
    dirName,
    cleanAnsi: value?.cleanAnsi !== false,
    redactSecrets: Boolean(value?.redactSecrets),
  };
}

// Simulates simple carriage-return (\r) overwrites and backspace (\b) erasures
// on a single line while preserving tabs and trailing-trimmed MySQL/table spacing.
function applyLineControls(line) {
  const chars = [];
  let col = 0;
  for (const ch of line) {
    const code = ch.codePointAt(0);
    if (ch === '\r') {
      col = 0;
      continue;
    }
    if (ch === '\b') {
      col = Math.max(0, col - 1);
      continue;
    }
    if (ch !== '\t' && (code < 0x20 || code === 0x7f)) {
      continue;
    }
    chars[col] = ch;
    col += 1;
  }
  return chars.map(ch => ch ?? ' ').join('').replace(/[ \t]+$/, '');
}

// Strips ANSI/VT escape sequences and normalizes line controls so captured
// terminal logs are clean plain text suitable for AI agents.
export function cleanTerminalOutput(raw) {
  if (!raw) return '';
  let text = String(raw).replace(/\r\n/g, '\n');
  // OSC sequences: ESC ] ... (BEL or ST)
  text = text.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
  // DCS / SOS / PM / APC sequences: ESC P/X/^/_ ... ST
  text = text.replace(/\x1b[PX^_][\s\S]*?\x1b\\/g, '');
  // CSI sequences: ESC [ ... final byte
  text = text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
  // Charset designations: ESC ( / ) / * / + <char>
  text = text.replace(/\x1b[()*+][0-9A-Za-z]/g, '');
  // Remaining 2-char ESC sequences
  text = text.replace(/\x1b[@-Z\\-_]/g, '');
  return text.split('\n').map(applyLineControls).join('\n');
}

export function redactOutput(text) {
  return String(text ?? '').split('\n').map(redactCommand).join('\n');
}

export function sanitizeLabel(label) {
  const cleaned = String(label ?? '')
    .trim()
    .replace(/[^A-Za-z0-9._\-\u4e00-\u9fa5]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 40);
  return cleaned || 'terminal';
}

export function buildRecordingFilename({ label, date = new Date(), extension = 'log' } = {}) {
  const pad = n => String(n).padStart(2, '0');
  const stamp = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
  const ext = String(extension || 'log').replace(/[^A-Za-z0-9]/g, '') || 'log';
  return `sshpad-${sanitizeLabel(label)}-${stamp}.${ext}`;
}

export function formatBytes(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = n => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

const encoder = new TextEncoder();

export function prepareRecordingFile({ rawText, label, alreadyClean = false, settings, date = new Date() }) {
  const opts = normalizeRecordingSettings(settings);
  let content = String(rawText ?? '');
  if (!alreadyClean && opts.cleanAnsi) {
    content = cleanTerminalOutput(content);
  }
  if (opts.redactSecrets) {
    content = redactOutput(content);
  }
  const extension = (alreadyClean || opts.cleanAnsi) ? 'log' : 'ansi';
  const filename = buildRecordingFilename({ label, date, extension });
  const bytes = encoder.encode(content).byteLength;
  const lines = content ? (content.endsWith('\n') ? content.slice(0, -1).split('\n').length : content.split('\n').length) : 0;
  return { content, filename, bytes, lines };
}
