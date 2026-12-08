/**
 * Storage module for Antigravity Margin Notes (v2.0.0).
 * - Primary persistence: chrome.storage.local (keyed by conversationId)
 * - Optional local project folder sync: delegated via background.js -> Native Messaging host
 *   (completely avoids cross-origin iframe `showDirectoryPicker` SecurityError).
 */
(() => {
  const STORAGE_PREFIX = 'ag_mn_conv_';
  const FOLDER_KEY = 'ag_mn_bound_folder';

  function sanitizeFileName(convId) {
    return String(convId || 'default')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 80);
  }

  const MarginStorage = {
    getConversationId() {
      const url = new URL(location.href);
      const pathParts = url.pathname.split('/').filter(Boolean);
      const meaningful = pathParts.filter(
        (p) => !['web', 'app', 'chat', 'c', 'conversation', 'conversations', 'remote'].includes(p.toLowerCase())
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

      try {
        const folderRes = await chrome.runtime.sendMessage({
          type: 'AG_MN_LOAD_FOLDER',
          convId,
        });
        const fsNotes = Array.isArray(folderRes?.notes) ? folderRes.notes : null;
        if (fsNotes && fsNotes.length > localNotes.length) {
          await chrome.storage.local.set({ [key]: fsNotes });
          return fsNotes;
        }
      } catch {
        // ignore if native host not installed yet
      }

      return localNotes;
    },

    async saveNotes(convId, notes) {
      const key = STORAGE_PREFIX + convId;
      await chrome.storage.local.set({ [key]: notes });
      try {
        await chrome.runtime.sendMessage({
          type: 'AG_MN_SYNC_FOLDER',
          convId,
          url: location.href,
          notes,
        });
      } catch {
        // ignore if native host not installed yet
      }
      return { ok: true };
    },

    async bindProjectFolder() {
      const res = await chrome.runtime.sendMessage({ type: 'AG_MN_PICK_FOLDER' });
      if (res?.cancelled) {
        const err = new Error('cancelled');
        err.name = 'AbortError';
        throw err;
      }
      if (!res?.ok || !res?.folder) {
        throw new Error(res?.error || '本地桥接尚未安装，请先点击扩展图标完成一键注册。');
      }
      return res.folder.name;
    },

    async getProjectFolderStatus() {
      const res = await chrome.storage.local.get(FOLDER_KEY);
      const folder = res[FOLDER_KEY];
      if (!folder?.path) {
        return { bound: false, granted: false, name: '', path: '' };
      }
      return { bound: true, granted: true, name: folder.name || folder.path, path: folder.path };
    },
  };

  window.__AG_MARGIN_STORAGE__ = MarginStorage;
})();
