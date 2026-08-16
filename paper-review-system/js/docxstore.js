/* ===========================
   原始 docx 持久化（IndexedDB）
   保真导出的前提：必须保留用户上传的原始 docx 字节流，
   导出时在原始 document.xml 上叠加修订/批注，而非重建。
   - 为何不用 localStorage：Store 把整份 data（含 manuscriptHtml）序列化进
     localStorage，5MB 上限，整个 docx 转 base64 会直接爆；IndexedDB 无此限制。
   - key = manuscriptId，value = 原始 docx ArrayBuffer。
   复用 kbstore.js 的 IDB 模式（注意 IDBTransaction 触发 oncomplete 而非 onsuccess）。
   =========================== */
const DocxStore = (function () {
  const DB_NAME = 'paper_review_docx';
  const DB_VERSION = 1;
  const STORE = 'docx';

  let _dbPromise = null;

  function _open() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('当前环境不支持 IndexedDB'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'msId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return _dbPromise;
  }

  function _promisify(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function _txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('事务被中止'));
    });
  }

  // 存原始 docx（ArrayBuffer 或 Blob 均可，IndexedDB 原生支持）
  async function put(msId, buffer) {
    if (!msId) return;
    const db = await _open();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ msId: msId, buf: buffer, ts: Date.now() });
    return _txDone(tx);
  }

  // 取原始 docx，返回 ArrayBuffer（存的是 ArrayBuffer 时直接返回；存 Blob 时转 ArrayBuffer）
  async function get(msId) {
    if (!msId) return null;
    const db = await _open();
    const rec = await _promisify(db.transaction(STORE, 'readonly').objectStore(STORE).get(msId));
    if (!rec) return null;
    const buf = rec.buf;
    if (buf instanceof ArrayBuffer) return buf;
    if (buf && typeof buf.arrayBuffer === 'function') return await buf.arrayBuffer();
    if (buf && buf.buffer) return buf.buffer;
    return null;
  }

  async function remove(msId) {
    if (!msId) return;
    const db = await _open();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(msId);
    return _txDone(tx);
  }

  // 批量删除（稿件库批量移除时调用）
  async function removeByIds(ids) {
    if (!ids || ids.length === 0) return;
    const db = await _open();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    ids.forEach((id) => store.delete(id));
    return _txDone(tx);
  }

  return { put, get, remove, removeByIds };
})();
