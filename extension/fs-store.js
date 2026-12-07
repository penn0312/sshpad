// Extension-origin IndexedDB store for persisting FileSystemDirectoryHandle.
// Never imported in webpage contexts.
const DB_NAME = 'sshpad-fs';
const STORE_NAME = 'handles';
const KEY = 'recording-dir';

function openFsDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('无法打开本地目录句柄存储。'));
  });
}

async function runTx(mode, action) {
  const db = await openFsDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      const req = action(store);
      let result;
      if (req) {
        req.onsuccess = () => { result = req.result; };
        req.onerror = () => reject(req.error || new Error('目录句柄存储操作失败。'));
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('目录句柄事务失败。'));
      tx.onabort = () => reject(tx.error || new Error('目录句柄事务已中止。'));
    });
  } finally {
    db.close();
  }
}

export async function getSavedDirHandle() {
  try {
    return (await runTx('readonly', store => store.get(KEY))) ?? null;
  } catch {
    return null;
  }
}

export async function setSavedDirHandle(handle) {
  await runTx('readwrite', store => store.put(handle, KEY));
}

export async function clearSavedDirHandle() {
  await runTx('readwrite', store => store.delete(KEY));
}

export async function queryDirPermission(handle, timeoutMs = 3000) {
  if (!handle || typeof handle.queryPermission !== 'function') return 'unsupported';
  let timer = 0;
  try {
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => resolve('prompt'), timeoutMs);
    });
    return await Promise.race([handle.queryPermission({ mode: 'readwrite' }), timeout]);
  } catch {
    return 'prompt';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function writeTextToDirectory(dirHandle, filename, content) {
  const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(content);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => {});
    throw error;
  }
}

// Separate IndexedDB database for pending save payloads so Service Worker
// restarts never lose unsaved terminal recordings, without touching sshpad-fs v1.
const PENDING_DB_NAME = 'sshpad-pending-saves';
const PENDING_STORE_NAME = 'saves';

function openPendingDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PENDING_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PENDING_STORE_NAME)) {
        db.createObjectStore(PENDING_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('无法打开待保存内容存储。'));
  });
}

async function runPendingTx(mode, action) {
  const db = await openPendingDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PENDING_STORE_NAME, mode);
      const store = tx.objectStore(PENDING_STORE_NAME);
      const req = action(store);
      let result;
      if (req) {
        req.onsuccess = () => { result = req.result; };
        req.onerror = () => reject(req.error || new Error('待保存内容存储操作失败。'));
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('待保存内容事务失败。'));
      tx.onabort = () => reject(tx.error || new Error('待保存内容事务已中止。'));
    });
  } finally {
    db.close();
  }
}

export async function putPendingSave(id, record) {
  await runPendingTx('readwrite', store => store.put({ ...record, id }, id));
}

export async function getPendingSave(id) {
  try {
    return (await runPendingTx('readonly', store => store.get(id))) ?? null;
  } catch {
    return null;
  }
}

export async function deletePendingSave(id) {
  await runPendingTx('readwrite', store => store.delete(id));
}

export async function pruneExpiredPendingSaves(cutoffMs) {
  const db = await openPendingDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(PENDING_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PENDING_STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        if (!(cursor.value?.createdAt >= cutoffMs)) cursor.delete();
        cursor.continue();
      };
      req.onerror = () => reject(req.error || new Error('清理过期录制内容失败。'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('清理过期录制事务失败。'));
      tx.onabort = () => reject(tx.error || new Error('清理过期录制事务已中止。'));
    });
  } finally {
    db.close();
  }
}
