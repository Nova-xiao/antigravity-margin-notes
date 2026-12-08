/**
 * Antigravity Margin Notes - Background Service Worker (v2.0.0)
 *
 * - Manages on-demand Native Messaging connection to `com.antigravity.margin_notes`
 * - Runs all `ask` requests decoupled from tab/conversation navigation so switching
 *   conversations mid-response NEVER loses the pending question or its reply
 * - Persists completed/errored replies directly under the original `convId` in
 *   chrome.storage.local and syncs to the bound local project folder
 */

const HOST_NAME = 'com.antigravity.margin_notes';
const STORAGE_PREFIX = 'ag_mn_conv_';
const FOLDER_KEY = 'ag_mn_bound_folder';

let nativePort = null;
let reqSeq = 1;

// Active RPC promises for one-shot commands (ping, pick_folder, sync_notes, load_notes)
const pendingRpc = new Map();

// Active streaming ask requests: requestId -> { convId, noteId, url, partialText }
const inFlightAsks = new Map();

function nextRequestId(prefix = 'req') {
  return `${prefix}_${Date.now()}_${reqSeq++}`;
}

function broadcastToTabs(payload) {
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (!tab.id) continue;
      chrome.tabs.sendMessage(tab.id, payload).catch(() => {});
    }
  });
}

async function getBoundFolder() {
  const res = await chrome.storage.local.get(FOLDER_KEY);
  return res[FOLDER_KEY] || null;
}

async function persistAskResult(convId, noteId, url, { replyText, errorText }) {
  const key = STORAGE_PREFIX + convId;
  const res = await chrome.storage.local.get(key);
  const notes = Array.isArray(res[key]) ? res[key] : [];
  const note = notes.find((n) => n.id === noteId);
  if (!note) return;

  note.messages = Array.isArray(note.messages) ? note.messages : [];
  if (errorText) {
    note.messages.push({ role: 'error', text: errorText, ts: Date.now() });
  } else if (replyText) {
    note.messages.push({ role: 'assistant', text: replyText, ts: Date.now() });
  }
  note.isPending = false;

  await chrome.storage.local.set({ [key]: notes });

  // Also sync to bound local folder if configured
  const folder = await getBoundFolder();
  if (folder?.path) {
    try {
      await sendNativeRpc({
        action: 'sync_notes',
        folderPath: folder.path,
        convId,
        url: url || '',
        notes,
      });
    } catch {
      // ignore folder sync error
    }
  }
}

function ensureNativePort() {
  if (nativePort) return nativePort;

  const port = chrome.runtime.connectNative(HOST_NAME);
  nativePort = port;

  port.onMessage.addListener((msg) => {
    const reqId = msg?.requestId;

    // 1. One-shot RPC responses
    if (reqId && pendingRpc.has(reqId)) {
      const { resolve, reject } = pendingRpc.get(reqId);
      pendingRpc.delete(reqId);
      if (msg.type === 'error') reject(new Error(msg.error || 'Native host error'));
      else resolve(msg);
      return;
    }

    // 2. Streaming ask responses
    if (reqId && inFlightAsks.has(reqId)) {
      const state = inFlightAsks.get(reqId);
      if (msg.type === 'chunk') {
        state.partialText = msg.text || '';
        broadcastToTabs({
          type: 'AG_MN_STREAM_UPDATE',
          convId: state.convId,
          noteId: state.noteId,
          partialText: state.partialText,
          done: false,
        });
      } else if (msg.type === 'done') {
        inFlightAsks.delete(reqId);
        const finalText = (msg.text || state.partialText || '').trim();
        persistAskResult(state.convId, state.noteId, state.url, { replyText: finalText }).then(() => {
          broadcastToTabs({
            type: 'AG_MN_STREAM_UPDATE',
            convId: state.convId,
            noteId: state.noteId,
            partialText: finalText,
            done: true,
          });
        });
      } else if (msg.type === 'error') {
        inFlightAsks.delete(reqId);
        const errMsg = msg.error || '调用本地 agy 失败';
        persistAskResult(state.convId, state.noteId, state.url, { errorText: errMsg }).then(() => {
          broadcastToTabs({
            type: 'AG_MN_STREAM_UPDATE',
            convId: state.convId,
            noteId: state.noteId,
            error: errMsg,
            done: true,
          });
        });
      }
    }
  });

  port.onDisconnect.addListener(() => {
    const lastErr = chrome.runtime.lastError?.message || 'Native Messaging Host 未安装或已断开';
    nativePort = null;

    for (const [reqId, { reject }] of pendingRpc.entries()) {
      pendingRpc.delete(reqId);
      reject(new Error(lastErr));
    }

    for (const [reqId, state] of inFlightAsks.entries()) {
      inFlightAsks.delete(reqId);
      persistAskResult(state.convId, state.noteId, state.url, { errorText: lastErr }).then(() => {
        broadcastToTabs({
          type: 'AG_MN_STREAM_UPDATE',
          convId: state.convId,
          noteId: state.noteId,
          error: lastErr,
          done: true,
        });
      });
    }
  });

  return port;
}

function sendNativeRpc(payload, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const requestId = nextRequestId(payload.action || 'rpc');
    const timer = setTimeout(() => {
      if (pendingRpc.has(requestId)) {
        pendingRpc.delete(requestId);
        reject(new Error('本地桥接响应超时'));
      }
    }, timeoutMs);

    pendingRpc.set(requestId, {
      resolve: (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });

    try {
      const port = ensureNativePort();
      port.postMessage({ ...payload, requestId });
    } catch (err) {
      clearTimeout(timer);
      pendingRpc.delete(requestId);
      reject(err);
    }
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'AG_MN_PING_HOST') {
    sendNativeRpc({ action: 'ping' }, 5000)
      .then((res) => {
        sendResponse({
          ok: true,
          hostInstalled: true,
          hasAgy: Boolean(res.hasAgy),
          agyPath: res.agyPath || '',
          extensionId: chrome.runtime.id,
        });
      })
      .catch((err) => {
        sendResponse({
          ok: false,
          hostInstalled: false,
          hasAgy: false,
          error: err?.message || 'Native Host 未注册',
          extensionId: chrome.runtime.id,
        });
      });
    return true;
  }

  if (msg.type === 'AG_MN_GET_INFLIGHT') {
    const active = {};
    for (const state of inFlightAsks.values()) {
      if (state.convId === msg.convId) {
        active[state.noteId] = { partialText: state.partialText || '' };
      }
    }
    sendResponse({ ok: true, active });
    return;
  }

  if (msg.type === 'AG_MN_ASK') {
    const { convId, noteId, url, quoteText, question, history, pageContext } = msg;
    const requestId = nextRequestId('ask');
    inFlightAsks.set(requestId, { convId, noteId, url: url || '', partialText: '' });

    try {
      const port = ensureNativePort();
      port.postMessage({
        action: 'ask',
        requestId,
        convId,
        quoteText,
        question,
        history,
        pageContext,
      });
      sendResponse({ ok: true, requestId });
    } catch (err) {
      inFlightAsks.delete(requestId);
      const errMsg = err?.message || '无法连接本地 Native Host';
      persistAskResult(convId, noteId, url, { errorText: errMsg }).then(() => {
        sendResponse({ ok: false, error: errMsg });
      });
    }
    return true;
  }

  if (msg.type === 'AG_MN_PICK_FOLDER') {
    // Allow generous timeout while user browses the macOS folder picker dialog
    sendNativeRpc({ action: 'pick_folder' }, 120000)
      .then(async (res) => {
        if (res.cancelled || !res.folderPath) {
          sendResponse({ ok: false, cancelled: true });
          return;
        }
        const folder = { path: res.folderPath, name: res.folderName };
        await chrome.storage.local.set({ [FOLDER_KEY]: folder });
        sendResponse({ ok: true, folder });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err?.message || '无法打开本地目录选择器' });
      });
    return true;
  }

  if (msg.type === 'AG_MN_SYNC_FOLDER') {
    getBoundFolder()
      .then((folder) => {
        if (!folder?.path) {
          sendResponse({ ok: false, skipped: true });
          return;
        }
        return sendNativeRpc({
          action: 'sync_notes',
          folderPath: folder.path,
          convId: msg.convId,
          url: msg.url || '',
          notes: msg.notes || [],
        }).then((res) => sendResponse({ ok: Boolean(res.ok) }));
      })
      .catch((err) => sendResponse({ ok: false, error: err?.message }));
    return true;
  }

  if (msg.type === 'AG_MN_LOAD_FOLDER') {
    getBoundFolder()
      .then((folder) => {
        if (!folder?.path) {
          sendResponse({ ok: true, notes: null });
          return;
        }
        return sendNativeRpc({
          action: 'load_notes_from_folder',
          folderPath: folder.path,
          convId: msg.convId,
        }).then((res) => sendResponse({ ok: true, notes: res.notes || null }));
      })
      .catch(() => sendResponse({ ok: false, notes: null }));
    return true;
  }

  if (msg.type === 'AG_MN_OPEN_URL') {
    const url = String(msg.url || '').trim();
    if (/^(https?:\/\/|mailto:)/i.test(url)) {
      chrome.tabs.create({ url }).then(
        () => sendResponse({ ok: true }),
        (err) => sendResponse({ ok: false, error: err?.message || '无法打开链接' })
      );
      return true;
    }
    sendResponse({ ok: false, error: '不支持的链接协议' });
    return;
  }

  if (msg.type === 'AG_MN_READ_FILE') {
    sendNativeRpc({ action: 'read_file', filePath: msg.filePath }, 10000)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err?.message || '读取文件失败' }));
    return true;
  }
});
