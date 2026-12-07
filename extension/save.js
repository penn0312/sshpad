import { getSavedDirHandle, setSavedDirHandle, writeTextToDirectory } from './fs-store.js';
import { formatBytes } from './recording.js';

const view = id => document.getElementById(id);
const saveId = new URLSearchParams(location.search).get('id');

let payload = null;
let busy = false;

function setStatus(text, isError = false) {
  const node = view('save-status');
  node.textContent = text;
  node.dataset.level = isError ? 'error' : 'ok';
}

function validateFilename(name) {
  const trimmed = String(name ?? '').trim();
  if (!trimmed || trimmed === '.' || trimmed === '..' || /[/\\]/.test(trimmed)) {
    throw new Error('文件名不能为空，且不能包含路径分隔符（/ 或 \\）。');
  }
  return trimmed;
}

function loadPending(id) {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connect({ name: 'sshpad-save-fetch' });
    const chunks = [];
    let meta = null;
    let settled = false;

    port.onMessage.addListener(msg => {
      if (msg.type === 'meta') {
        meta = msg;
      } else if (msg.type === 'chunk') {
        chunks.push(msg.data);
      } else if (msg.type === 'end') {
        settled = true;
        port.disconnect();
        resolve({ ...meta, content: chunks.join('') });
      } else if (msg.type === 'error') {
        settled = true;
        port.disconnect();
        reject(new Error(msg.reason || '未找到待保存的终端输出。'));
      }
    });

    port.onDisconnect.addListener(() => {
      if (!settled) reject(new Error('与扩展后台的连接已断开。'));
    });

    port.postMessage({ type: 'get', id });
  });
}

let cleared = false;
async function clearPending() {
  if (!saveId || cleared) return;
  cleared = true;
  await chrome.runtime.sendMessage({ type: 'recording-pending-clear', id: saveId }).catch(() => {});
}

window.addEventListener('pagehide', () => {
  clearPending();
});

function setBusy(next) {
  busy = next;
  for (const id of ['grant-and-save', 'pick-dir-save', 'download-file', 'filename', 'remember-dir']) {
    const el = view(id);
    if (el) el.disabled = next;
  }
}

async function finishSuccess(message) {
  await clearPending();
  setStatus(message);
  setTimeout(() => window.close(), 900);
}

async function saveToDirectory(dirHandle, remember) {
  const filename = validateFilename(view('filename').value);
  await writeTextToDirectory(dirHandle, filename, payload.content);
  if (remember) {
    await setSavedDirHandle(dirHandle);
    await chrome.runtime.sendMessage({ type: 'recording-settings', dirName: dirHandle.name });
  }
  await finishSuccess(`已保存到 ${dirHandle.name}/${filename}`);
}

view('grant-and-save').addEventListener('click', async () => {
  if (busy || !payload) return;
  setBusy(true);
  setStatus('');
  try {
    const handle = await getSavedDirHandle();
    if (!handle || typeof handle.requestPermission !== 'function') {
      throw new Error('固定目录句柄已失效，请点「选择目录并保存」重新选择。');
    }
    const perm = await handle.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      throw new Error('未获得目录写入权限，请重新授权或改选其他目录。');
    }
    await saveToDirectory(handle, false);
  } catch (error) {
    setStatus(error.message || '写入固定目录失败。', true);
    setBusy(false);
  }
});

view('pick-dir-save').addEventListener('click', async () => {
  if (busy || !payload) return;
  if (typeof window.showDirectoryPicker !== 'function') {
    setStatus('当前浏览器不支持目录选择器，请使用「直接下载文件」。', true);
    return;
  }
  let filename;
  try {
    filename = validateFilename(view('filename').value);
  } catch (error) {
    setStatus(error.message, true);
    return;
  }
  setBusy(true);
  setStatus('');
  try {
    const dirHandle = await window.showDirectoryPicker({ id: 'sshpad-recordings', mode: 'readwrite' });
    view('filename').value = filename;
    await saveToDirectory(dirHandle, view('remember-dir').checked);
  } catch (error) {
    if (error?.name === 'AbortError') {
      setStatus('已取消选择目录。');
    } else {
      setStatus(error.message || '保存文件失败。', true);
    }
    setBusy(false);
  }
});

view('download-file').addEventListener('click', async () => {
  if (busy || !payload) return;
  let filename;
  try {
    filename = validateFilename(view('filename').value);
  } catch (error) {
    setStatus(error.message, true);
    return;
  }
  setBusy(true);
  setStatus('');
  try {
    const blob = new Blob([payload.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    await finishSuccess(`已开始下载 ${filename}`);
  } catch (error) {
    setStatus(error.message || '下载失败。', true);
    setBusy(false);
  }
});

(async () => {
  if (!saveId) {
    view('save-meta').textContent = '缺少保存任务编号，请重新停止录制或导出缓冲。';
    return;
  }
  try {
    payload = await loadPending(saveId);
    const parts = [`${payload.lines} 行`, formatBytes(payload.bytes)];
    if (payload.stopReason === 'disconnected') parts.push('终端已断开，已保留已录制内容');
    if (payload.stopReason === 'limit' || payload.truncated) parts.push('已达 50 MB 上限并截断');
    view('save-meta').textContent = parts.join(' · ');
    view('filename').value = payload.filename;
    if (payload.needsPermission && payload.dirName) {
      const grantBtn = view('grant-and-save');
      grantBtn.textContent = `授权并保存到「${payload.dirName}」`;
      grantBtn.hidden = false;
      view('pick-dir-save').classList.add('secondary');
    }
    view('save-body').hidden = false;
  } catch (error) {
    view('save-meta').textContent = error.message;
  }
})();
