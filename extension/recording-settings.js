import { clearSavedDirHandle, getSavedDirHandle, queryDirPermission, setSavedDirHandle } from './fs-store.js';

const view = id => document.getElementById(id);

export function setupRecording(request) {
  let settings = { dirName: null, cleanAnsi: true, redactSecrets: false };

  async function render() {
    const cleanBox = view('recording-clean-ansi');
    const redactBox = view('recording-redact-secrets');
    const clearBtn = view('clear-recording-dir');
    const summary = view('recording-dir-summary');

    cleanBox.checked = settings.cleanAnsi !== false;
    redactBox.checked = Boolean(settings.redactSecrets);
    clearBtn.disabled = !settings.dirName;

    if (!settings.dirName) {
      summary.textContent = '未设置固定目录（停止录制时将弹窗让你选择目录）';
      return;
    }

    const handle = await getSavedDirHandle();
    if (!handle) {
      summary.textContent = `固定目录：${settings.dirName}（句柄已失效，请重新选择或改用弹窗）`;
      return;
    }
    const perm = await queryDirPermission(handle);
    if (perm === 'granted') {
      summary.textContent = `固定目录：${settings.dirName}（已授权，停止录制后直接写入）`;
    } else if (perm === 'prompt') {
      summary.textContent = `固定目录：${settings.dirName}（下次保存时需在弹窗确认一次授权）`;
    } else {
      summary.textContent = `固定目录：${settings.dirName}（需重新选择目录）`;
    }
  }

  view('choose-recording-dir').addEventListener('click', async () => {
    view('recording-status').textContent = '';
    if (typeof window.showDirectoryPicker !== 'function') {
      view('recording-status').textContent = '当前浏览器不支持目录选择器。';
      return;
    }
    try {
      const dirHandle = await window.showDirectoryPicker({ id: 'sshpad-recordings', mode: 'readwrite' });
      await setSavedDirHandle(dirHandle);
      const result = await request({ type: 'recording-settings', dirName: dirHandle.name });
      settings = result.recording;
      await render();
      view('recording-status').textContent = `已设置固定目录：${dirHandle.name}。`;
    } catch (error) {
      if (error?.name === 'AbortError') return;
      view('recording-status').textContent = error?.message || '选择目录失败。';
    }
  });

  view('clear-recording-dir').addEventListener('click', async () => {
    view('recording-status').textContent = '';
    try {
      await clearSavedDirHandle();
      const result = await request({ type: 'recording-settings', dirName: null });
      settings = result.recording;
      await render();
      view('recording-status').textContent = '已清除固定目录，之后停止录制时将弹窗选择目录。';
    } catch (error) {
      view('recording-status').textContent = error?.message || '清除失败。';
    }
  });

  view('recording-clean-ansi').addEventListener('change', async event => {
    view('recording-status').textContent = '';
    try {
      const result = await request({ type: 'recording-settings', cleanAnsi: event.target.checked });
      settings = result.recording;
      await render();
    } catch (error) {
      view('recording-status').textContent = error?.message || '保存设置失败。';
    }
  });

  view('recording-redact-secrets').addEventListener('change', async event => {
    view('recording-status').textContent = '';
    try {
      const result = await request({ type: 'recording-settings', redactSecrets: event.target.checked });
      settings = result.recording;
      await render();
    } catch (error) {
      view('recording-status').textContent = error?.message || '保存设置失败。';
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.recordingSettings?.newValue) {
      settings = changes.recordingSettings.newValue;
      render();
    }
  });

  return {
    showRecording(next) {
      if (next) settings = next;
      return render();
    },
  };
}
