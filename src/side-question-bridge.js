/**
 * Side Question Bridge (v1.2.0 - Zero-Calibration Native Antigravity Web Integration).
 *
 * Uses Antigravity Web's real DOM structure inside antigravity.static.usercontent.goog:
 * - Main & Side Question inputs: [aria-label="Message input"] (rightmost = Side Question)
 * - Aux Side Panel toggle: [data-testid="toggle-aux-sidebar"]
 * - New tab menu button: [data-testid="side-panel-new-tab-button"]
 * - Send button: [data-testid="send-button"]
 *
 * Automatically opens the Aux Side Panel & Side Question tab silently when needed,
 * streams the reply into the anchored Margin Notes card, and auto-closes when done.
 */
(() => {
  const HOST_ROOT_ID = 'ag-margin-notes-root';

  const SEL_MESSAGE_INPUT = '[aria-label="Message input"]';
  const SEL_TOGGLE_SIDEBAR = '[data-testid="toggle-aux-sidebar"]';
  const SEL_NEW_TAB_BTN = '[data-testid="side-panel-new-tab-button"]';
  const SEL_SEND_BTN = '[data-testid="send-button"]';

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function isVisible(el, ignoreOpacity = false) {
    if (!el || !el.isConnected) return false;
    if (el.closest(`#${HOST_ROOT_ID}`)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (!ignoreOpacity && style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 8 && rect.height > 8;
  }

  /**
   * Returns { mainInput, sideInput } by inspecting all visible [aria-label="Message input"].
   * When Side Question is open, there are 2 composers: left = main chat, right = Side Question.
   */
  function getMessageInputs() {
    const all = Array.from(document.querySelectorAll(SEL_MESSAGE_INPUT)).filter((el) =>
      isVisible(el, true)
    );
    all.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    if (all.length >= 2) {
      return { mainInput: all[0], sideInput: all[all.length - 1] };
    }
    return { mainInput: all[0] || null, sideInput: null };
  }

  /**
   * Walks up from sideInput to find the highest ancestor that does NOT contain mainInput.
   * That exact node is the Aux Side Panel container.
   */
  function findAuxPanelContainer(sideInput, mainInput) {
    if (!sideInput) return null;
    let cur = sideInput;
    while (cur.parentElement && cur.parentElement !== document.body) {
      if (mainInput && cur.parentElement.contains(mainInput)) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return cur;
  }

  function findSendButtonInPanel(panelEl, sideInput) {
    if (panelEl) {
      const btn = panelEl.querySelector(SEL_SEND_BTN);
      if (btn) return btn;
    }
    const all = Array.from(document.querySelectorAll(SEL_SEND_BTN)).filter((el) =>
      isVisible(el, true)
    );
    if (all.length >= 2) {
      all.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      return all[all.length - 1];
    }
    return sideInput?.closest('form')?.querySelector('button[type="submit"]') || null;
  }

  function findResponseContainer(panelEl, sideInput) {
    if (!panelEl) return null;
    const composerRoot =
      sideInput?.closest('form') ||
      sideInput?.parentElement?.parentElement?.parentElement ||
      sideInput;

    const candidates = Array.from(panelEl.querySelectorAll('div, section, main')).filter((el) => {
      if (!isVisible(el, true)) return false;
      if (sideInput && (el.contains(sideInput) || sideInput.contains(el))) return false;
      if (composerRoot && (el.contains(composerRoot) || composerRoot.contains(el))) return false;
      if (el.querySelector(SEL_NEW_TAB_BTN)) return false;
      const rect = el.getBoundingClientRect();
      return rect.width >= 150 && rect.height >= 80;
    });

    // Prefer scrollable message viewport
    const scrollable = candidates.filter((el) => {
      const oy = window.getComputedStyle(el).overflowY;
      return oy === 'auto' || oy === 'scroll';
    });

    const pool = scrollable.length > 0 ? scrollable : candidates;
    pool.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    });

    return pool[0] || panelEl;
  }

  function cloakPanel(panelEl) {
    if (!panelEl || panelEl === document.body || panelEl === document.documentElement) {
      return () => {};
    }
    const rect = panelEl.getBoundingClientRect();
    if (rect.width > window.innerWidth * 0.75) return () => {};

    const prevOpacity = panelEl.style.opacity;
    const prevPointer = panelEl.style.pointerEvents;
    panelEl.style.setProperty('opacity', '0', 'important');
    panelEl.style.setProperty('pointer-events', 'none', 'important');

    return () => {
      if (!panelEl.isConnected) return;
      if (prevOpacity) panelEl.style.opacity = prevOpacity;
      else panelEl.style.removeProperty('opacity');
      if (prevPointer) panelEl.style.pointerEvents = prevPointer;
      else panelEl.style.removeProperty('pointer-events');
    };
  }

  function injectComposerText(inputEl, text) {
    inputEl.focus();

    if (inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT') {
      const proto =
        inputEl.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (nativeSetter) nativeSetter.call(inputEl, text);
      else inputEl.value = text;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    // Rich-text contenteditable / Lexical / ProseMirror composer
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(inputEl);
    selection.removeAllRanges();
    selection.addRange(range);

    let ok = false;
    try {
      ok = Boolean(document.execCommand && document.execCommand('insertText', false, text));
    } catch {
      ok = false;
    }

    if (!ok || !(inputEl.innerText || '').includes(text.slice(0, 12))) {
      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        const pasteEvt = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
        inputEl.dispatchEvent(pasteEvt);
      } catch {
        // fallback below
      }
    }

    if (!(inputEl.innerText || '').includes(text.slice(0, 12))) {
      inputEl.textContent = text;
      inputEl.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: text,
        })
      );
    }
  }

  function submitSideQuestion(panelEl, sideInput) {
    const sendBtn = findSendButtonInPanel(panelEl, sideInput);
    if (sendBtn && !sendBtn.disabled) {
      sendBtn.click();
      return;
    }

    const evtInit = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
    };
    sideInput.dispatchEvent(new KeyboardEvent('keydown', evtInit));
    sideInput.dispatchEvent(new KeyboardEvent('keypress', evtInit));
    sideInput.dispatchEvent(new KeyboardEvent('keyup', evtInit));
  }

  function cleanNoiseLines(text) {
    return text
      .split('\n')
      .filter((line) => {
        const t = line.trim();
        if (!t) return true;
        if (/^(New Side Question|Copy|Good response|Bad response|Fork Conversation|Send message)$/i.test(t)) {
          return false;
        }
        return true;
      })
      .join('\n')
      .trim();
  }

  function extractLatestReply(responseEl, baselineText, sentPrompt) {
    if (!responseEl) return '';
    const raw = (responseEl.innerText || '').trim();
    if (!raw || raw === baselineText) return '';

    let delta = raw;
    if (baselineText && raw.startsWith(baselineText)) {
      delta = raw.slice(baselineText.length).trim();
    } else if (baselineText) {
      const tail = baselineText.slice(-80);
      const tailIdx = raw.lastIndexOf(tail);
      if (tailIdx !== -1) {
        delta = raw.slice(tailIdx + tail.length).trim();
      }
    }

    // Strip the echoed user prompt at the beginning of the new turn
    const promptFirstLine = sentPrompt.split('\n')[0]?.trim() || '';
    const promptLastLine = sentPrompt.split('\n').filter(Boolean).pop()?.trim() || '';

    if (promptLastLine) {
      const lastIdx = delta.indexOf(promptLastLine);
      if (lastIdx !== -1) {
        const after = delta.slice(lastIdx + promptLastLine.length).trim();
        return cleanNoiseLines(after);
      }
    }

    if (promptFirstLine) {
      const firstIdx = delta.indexOf(promptFirstLine);
      if (firstIdx !== -1) {
        const after = delta.slice(firstIdx + sentPrompt.trim().length).trim();
        return cleanNoiseLines(after);
      }
    }

    return cleanNoiseLines(delta);
  }

  async function tryOpenSideQuestionTab() {
    // 1. Check if a Side Question tab already exists in the Aux Side Panel header
    const existingTab = Array.from(document.querySelectorAll('button, [role="tab"]')).find((el) => {
      if (!isVisible(el, true)) return false;
      const title = (el.getAttribute('title') || '').toLowerCase();
      const text = (el.textContent || '').trim().toLowerCase();
      return title.includes('side question') || text.includes('side question');
    });
    if (existingTab) {
      existingTab.click();
      await sleep(250);
      if (getMessageInputs().sideInput) return true;
    }

    // 2. Otherwise click the "+" New Tab button in the Aux Side Panel and pick Side Question
    const newTabBtn = document.querySelector(SEL_NEW_TAB_BTN);
    if (newTabBtn && isVisible(newTabBtn, true)) {
      newTabBtn.click();
      await sleep(250);

      const menuItems = Array.from(
        document.querySelectorAll('[role="menuitem"], [role="option"], button')
      ).filter((el) => isVisible(el, true));

      const sideQItem = menuItems.find((el) => {
        const lbl = [
          el.getAttribute('aria-label') || '',
          el.getAttribute('title') || '',
          el.textContent || '',
        ]
          .join(' ')
          .toLowerCase();
        return /side\s*question|btw/.test(lbl) && !/^close\s/i.test(lbl.trim());
      });

      if (sideQItem) {
        sideQItem.click();
        await sleep(300);
        return Boolean(getMessageInputs().sideInput);
      }
    }

    return false;
  }

  const SideQuestionBridge = {
    async getStatus() {
      const { sideInput } = getMessageInputs();
      if (sideInput) {
        return { ready: true, mode: 'connected' };
      }
      const toggleBtn = document.querySelector(SEL_TOGGLE_SIDEBAR);
      if (toggleBtn && isVisible(toggleBtn)) {
        return { ready: true, mode: 'standby' };
      }
      return { ready: false, mode: 'none' };
    },

    async ensureSideQuestionReady() {
      let { mainInput, sideInput } = getMessageInputs();
      if (sideInput) {
        const panelEl = findAuxPanelContainer(sideInput, mainInput);
        return { mainInput, sideInput, panelEl, autoOpenedSidebar: false };
      }

      let autoOpenedSidebar = false;
      const newTabVisible = isVisible(document.querySelector(SEL_NEW_TAB_BTN));

      // If the Aux Side Panel itself is closed, open it first
      if (!newTabVisible) {
        const toggleBtn = document.querySelector(SEL_TOGGLE_SIDEBAR);
        if (toggleBtn && isVisible(toggleBtn)) {
          toggleBtn.click();
          autoOpenedSidebar = true;
          await sleep(350);
        }
      }

      ({ mainInput, sideInput } = getMessageInputs());
      if (!sideInput) {
        await tryOpenSideQuestionTab();
      }

      // Wait up to 2s for the Side Question composer to mount
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        ({ mainInput, sideInput } = getMessageInputs());
        if (sideInput) break;
        await sleep(120);
      }

      const panelEl = sideInput ? findAuxPanelContainer(sideInput, mainInput) : null;
      return { mainInput, sideInput, panelEl, autoOpenedSidebar };
    },

    async ask({ quoteText, question, history = [], onStream }) {
      const { sideInput, panelEl, autoOpenedSidebar } = await this.ensureSideQuestionReady();
      if (!sideInput || !panelEl) {
        if (autoOpenedSidebar) {
          document.querySelector(SEL_TOGGLE_SIDEBAR)?.click();
        }
        throw new Error('未能自动唤起 Side Question，请确认当前已打开一个对话页面。');
      }

      const responseEl = findResponseContainer(panelEl, sideInput);
      const uncloak = autoOpenedSidebar ? cloakPanel(panelEl) : () => {};

      const clippedQuote =
        quoteText.length > 500 ? `${quoteText.slice(0, 500)}...` : quoteText;

      let composedPrompt = `针对主对话中的这段内容：\n> ${clippedQuote.replace(/\n/g, '\n> ')}\n\n`;
      if (history.length > 0) {
        const recent = history.slice(-4);
        composedPrompt += `（此前的批注讨论：${recent
          .map((m) => `${m.role === 'user' ? '问' : '答'}：${m.text.slice(0, 120)}`)
          .join(' | ')}）\n\n`;
      }
      composedPrompt += `追问：${question}`;

      const baselineText = (responseEl.innerText || '').trim();

      injectComposerText(sideInput, composedPrompt);
      await sleep(180);
      submitSideQuestion(panelEl, sideInput);

      return new Promise((resolve, reject) => {
        let lastReply = '';
        let settleTimer = null;
        let finished = false;
        const startedAt = Date.now();
        const MAX_WAIT_MS = 90000;
        const SETTLE_MS = 2400;

        const finish = (text, err) => {
          if (finished) return;
          finished = true;
          observer.disconnect();
          clearInterval(pollTimer);
          clearTimeout(settleTimer);
          clearTimeout(maxTimer);

          if (autoOpenedSidebar) {
            document.querySelector(SEL_TOGGLE_SIDEBAR)?.click();
            setTimeout(() => uncloak(), 180);
          }

          if (err) reject(err);
          else resolve(text);
        };

        const checkProgress = () => {
          const reply = extractLatestReply(responseEl, baselineText, composedPrompt);
          if (reply && reply !== lastReply) {
            lastReply = reply;
            if (typeof onStream === 'function') onStream(reply);
            clearTimeout(settleTimer);
            settleTimer = setTimeout(() => {
              const isStillGenerating = Array.from(panelEl.querySelectorAll('button')).some((b) => {
                if (!isVisible(b, true)) return false;
                const lbl = (b.getAttribute('aria-label') || b.textContent || '').toLowerCase();
                return /stop|cancel|停止/.test(lbl);
              });
              if (!isStillGenerating && lastReply) {
                finish(lastReply);
              } else if (Date.now() - startedAt > MAX_WAIT_MS) {
                finish(lastReply || '（获取回答超时，请重试）');
              }
            }, SETTLE_MS);
          }
        };

        const observer = new MutationObserver(checkProgress);
        observer.observe(responseEl, {
          childList: true,
          subtree: true,
          characterData: true,
        });

        const pollTimer = setInterval(checkProgress, 400);
        const maxTimer = setTimeout(() => {
          if (lastReply) finish(lastReply);
          else finish(null, new Error('等待 Side Question 回答超时，请重试。'));
        }, MAX_WAIT_MS);
      });
    },
  };

  window.__AG_SIDE_QUESTION_BRIDGE__ = SideQuestionBridge;
})();
