const CONTENT_FILES = [
  'src/vendor/marked.min.js',
  'src/vendor/katex.min.js',
  'src/markdown.js',
  'src/storage.js',
  'src/anchor.js',
  'src/drawer-ui.js',
  'src/content.js',
];

const statusEl = document.getElementById('status');
const toggleBtn = document.getElementById('toggle-btn');
const copyIdBtn = document.getElementById('copy-id-btn');

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function initStatus() {
  const extId = chrome.runtime.id;
  try {
    const res = await chrome.runtime.sendMessage({ type: 'AG_MN_PING_HOST' });
    if (res?.hostInstalled && res?.hasAgy) {
      statusEl.className = 'status ok';
      statusEl.textContent = `本地桥接已就绪 · agy 可用 (${res.agyPath})`;
    } else if (res?.hostInstalled && !res?.hasAgy) {
      statusEl.className = 'status warn';
      statusEl.textContent = '本地桥接已连接，但未检测到 agy CLI，请先安装并登录 agy。';
    } else {
      statusEl.className = 'status warn';
      statusEl.textContent = `本地桥接未注册 · 扩展 ID: ${extId}`;
      copyIdBtn.style.display = 'block';
      copyIdBtn.addEventListener('click', async () => {
        const cmd = `bash native-host/install.sh ${extId}`;
        await navigator.clipboard.writeText(cmd);
        copyIdBtn.textContent = '已复制注册命令！';
      });
    }
  } catch (err) {
    statusEl.className = 'status err';
    statusEl.textContent = `检测失败：${err?.message || '未知错误'}`;
  }
}

async function ensureInjectedAndToggle(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'AG_MN_TOGGLE_DRAWER' });
    return true;
  } catch {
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
    statusEl.className = 'status err';
    statusEl.textContent = `注入失败：${err?.message || '当前页面不允许注入脚本'}`;
  }
});

initStatus();
