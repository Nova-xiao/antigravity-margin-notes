const CONTENT_FILES = [
  'src/storage.js',
  'src/anchor.js',
  'src/side-question-bridge.js',
  'src/drawer-ui.js',
  'src/content.js',
];

const statusEl = document.getElementById('status');
const toggleBtn = document.getElementById('toggle-btn');

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function initStatus() {
  const tab = await getActiveTab();
  if (!tab?.url) {
    statusEl.textContent = '无法读取当前标签页 URL';
    return;
  }
  try {
    const u = new URL(tab.url);
    statusEl.textContent = `当前页面：${u.origin}`;
  } catch {
    statusEl.textContent = `当前页面：${tab.url}`;
  }
}

async function ensureInjectedAndToggle(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'AG_MN_TOGGLE_DRAWER' });
    return true;
  } catch {
    // Content script not injected yet — inject into all frames (including Antigravity app iframe)
    await chrome.scripting.insertCSS({
      target: { tabId, allFrames: true },
      files: ['src/content.css'],
    });
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: CONTENT_FILES,
    });
    await chrome.tabs.sendMessage(tabId, { type: 'AG_MN_TOGGLE_DRAWER' });
    return true;
  }
}

toggleBtn?.addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  try {
    await ensureInjectedAndToggle(tab.id);
    window.close();
  } catch (err) {
    statusEl.classList.add('err');
    statusEl.textContent = `注入失败：${err?.message || '当前页面不允许注入脚本（如 edge:// 页面）'}`;
  }
});

initStatus();
