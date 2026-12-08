/**
 * Storage module for Antigravity Margin Notes.
 * - Primary lightweight persistence: chrome.storage.local (keyed by conversationId)
 * - Optional project folder sync: File System Access API (directory handle cached in IndexedDB)
 *   Writes both machine-readable `.json` and human-readable `.md` per conversation.
 */
(() => {
  const STORAGE_PREFIX = 'ag_mn_conv_';
  const CALIBRATION_KEY = 'ag_mn_calibration';
  const IDB_NAME = 'ag_margin_notes_fs';
  const IDB_STORE = 'handles';
  const DIR_HANDLE_KEY = 'project_dir';

  let cachedDirHandle = null;

  function openIdb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveDirHandleToIdb(handle) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(handle, DIR_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function loadDirHandleFromIdb() {
    try {
      const db = await openIdb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(DIR_HANDLE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  async function clearDirHandleFromIdb() {
    cachedDirHandle = null;
    try {
      const db = await openIdb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(DIR_HANDLE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore
    }
  }

  function sanitizeFileName(convId) {
    return String(convId || 'default')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 80);
  }

  function formatNotesAsMarkdown(convId, url, notes) {
    const lines = [
      `# Antigravity Margin Notes`,
      ``,
      `- **Conversation**: \`${convId}\``,
      `- **URL**: ${url}`,
      `- **Updated**: ${new Date().toISOString()}`,
      `- **Notes Count**: ${notes.length}`,
      ``,
      `---`,
      ``,
    ];

    notes.forEach((note, idx) => {
      lines.push(`## ${idx + 1}. 批注 (${new Date(note.createdAt).toLocaleString()})`);
      lines.push(``);
      lines.push(`> ${note.quote.exact.replace(/\n/g, '\n> ')}`);
      lines.push(``);
      (note.messages || []).forEach((msg) => {
        const roleLabel = msg.role === 'user' ? '**问**' : '**答**';
        lines.push(`${roleLabel}: ${msg.text}`);
        lines.push(``);
      });
      lines.push(`---`);
      lines.push(``);
    });

    return lines.join('\n');
  }

  async function verifyPermission(handle, requestIfNeeded = false) {
    if (!handle) return false;
    const opts = { mode: 'readwrite' };
    if ((await handle.queryPermission(opts)) === 'granted') return true;
    if (requestIfNeeded) {
      return (await handle.requestPermission(opts)) === 'granted';
    }
    return false;
  }

  async function writeNotesToProjectDir(convId, notes) {
    if (!cachedDirHandle) {
      cachedDirHandle = await loadDirHandleFromIdb();
    }
    if (!cachedDirHandle) return false;

    const ok = await verifyPermission(cachedDirHandle, false);
    if (!ok) return false;

    const baseName = sanitizeFileName(convId);
    const payload = {
      version: 1,
      conversationId: convId,
      url: location.href,
      updatedAt: Date.now(),
      notes,
    };

    try {
      const jsonHandle = await cachedDirHandle.getFileHandle(`${baseName}.margin-notes.json`, {
        create: true,
      });
      const jsonWritable = await jsonHandle.createWritable();
      await jsonWritable.write(JSON.stringify(payload, null, 2));
      await jsonWritable.close();

      const mdHandle = await cachedDirHandle.getFileHandle(`${baseName}.margin-notes.md`, {
        create: true,
      });
      const mdWritable = await mdHandle.createWritable();
      await mdWritable.write(formatNotesAsMarkdown(convId, location.href, notes));
      await mdWritable.close();
      return true;
    } catch (err) {
      console.warn('[MarginNotes] Failed writing to project folder:', err);
      return false;
    }
  }

  async function readNotesFromProjectDir(convId) {
    if (!cachedDirHandle) {
      cachedDirHandle = await loadDirHandleFromIdb();
    }
    if (!cachedDirHandle) return null;

    const ok = await verifyPermission(cachedDirHandle, false);
    if (!ok) return null;

    const baseName = sanitizeFileName(convId);
    try {
      const jsonHandle = await cachedDirHandle.getFileHandle(`${baseName}.margin-notes.json`);
      const file = await jsonHandle.getFile();
      const text = await file.text();
      const parsed = JSON.parse(text);
      return Array.isArray(parsed.notes) ? parsed.notes : null;
    } catch {
      return null;
    }
  }

  const MarginStorage = {
    getConversationId() {
      const url = new URL(location.href);
      // Match typical Antigravity URL patterns like /conversations/<id> or query params
      const pathParts = url.pathname.split('/').filter(Boolean);
      const meaningful = pathParts.filter(
        (p) => !['app', 'chat', 'c', 'conversation', 'conversations', 'remote'].includes(p.toLowerCase())
      );
      if (meaningful.length > 0) {
        return meaningful[meaningful.length - 1];
      }
      const qp = url.searchParams.get('conversationId') || url.searchParams.get('id');
      if (qp) return qp;
      return `page_${sanitizeFileName(url.pathname || 'home')}`;
    },

    async loadNotes(convId) {
      const key = STORAGE_PREFIX + convId;
      const localRes = await chrome.storage.local.get(key);
      const localNotes = Array.isArray(localRes[key]) ? localRes[key] : [];

      const fsNotes = await readNotesFromProjectDir(convId);
      if (fsNotes && fsNotes.length > localNotes.length) {
        await chrome.storage.local.set({ [key]: fsNotes });
        return fsNotes;
      }
      return localNotes;
    },

    async saveNotes(convId, notes) {
      const key = STORAGE_PREFIX + convId;
      await chrome.storage.local.set({ [key]: notes });
      const syncedToFolder = await writeNotesToProjectDir(convId, notes);
      return { syncedToFolder };
    },

    async bindProjectFolder() {
      if (typeof window.showDirectoryPicker !== 'function') {
        throw new Error('当前浏览器不支持 File System Access API');
      }
      const handle = await window.showDirectoryPicker({
        id: 'antigravity-margin-notes',
        mode: 'readwrite',
      });
      const granted = await verifyPermission(handle, true);
      if (!granted) {
        throw new Error('未获得文件夹读写权限');
      }
      cachedDirHandle = handle;
      await saveDirHandleToIdb(handle);
      return handle.name;
    },

    async getProjectFolderStatus() {
      if (!cachedDirHandle) {
        cachedDirHandle = await loadDirHandleFromIdb();
      }
      if (!cachedDirHandle) {
        return { bound: false, granted: false, name: '' };
      }
      const granted = await verifyPermission(cachedDirHandle, false);
      return { bound: true, granted, name: cachedDirHandle.name || '已绑定目录' };
    },

    async reauthorizeProjectFolder() {
      if (!cachedDirHandle) {
        cachedDirHandle = await loadDirHandleFromIdb();
      }
      if (!cachedDirHandle) return false;
      return verifyPermission(cachedDirHandle, true);
    },

    async unbindProjectFolder() {
      await clearDirHandleFromIdb();
    },

    async loadCalibration() {
      const res = await chrome.storage.local.get(CALIBRATION_KEY);
      return res[CALIBRATION_KEY] || null;
    },

    async saveCalibration(calibration) {
      await chrome.storage.local.set({ [CALIBRATION_KEY]: calibration });
    },

    async clearCalibration() {
      await chrome.storage.local.remove(CALIBRATION_KEY);
    },
  };

  window.__AG_MARGIN_STORAGE__ = MarginStorage;
})();
