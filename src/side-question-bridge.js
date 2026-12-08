/**
 * Side Question Bridge (Plan B).
 * Bridges Margin Notes prompts directly to Antigravity Web's native Side Question (/btw)
 * so follow-up questions reuse the user's subscription quota and full main conversation context.
 *
 * Features:
 * - Smart heuristic detection of Side Question input & response container
 * - Built-in 2-step visual Element Calibrator (persisted in chrome.storage.local)
 * - Framework-safe input injection & live streaming response observer
 */
(() => {
  const HOST_ROOT_ID = 'ag-margin-notes-root';

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest(`#${HOST_ROOT_ID}`)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 10 && rect.height > 10;
  }

  function buildUniqueSelector(el) {
    if (!el || el === document.body) return 'body';
    if (el.id) return `#${CSS.escape(el.id)}`;

    const testId = el.getAttribute('data-testid') || el.getAttribute('data-test-id');
    if (testId) return `[data-testid="${CSS.escape(testId)}"]`;

    const aria = el.getAttribute('aria-label');
    if (aria && document.querySelectorAll(`[aria-label="${CSS.escape(aria)}"]`).length === 1) {
      return `${el.tagName.toLowerCase()}[aria-label="${CSS.escape(aria)}"]`;
    }

    const parts = [];
    let current = el;
    while (current && current !== document.body && parts.length < 5) {
      let sel = current.tagName.toLowerCase();
      if (current.id) {
        parts.unshift(`#${CSS.escape(current.id)}`);
        break;
      }
      const stableClasses = Array.from(current.classList || [])
        .filter((c) => c && !c.startsWith('ag-mn-') && !/^[a-z]{1,2}-[0-9a-f]{4,}$/i.test(c))
        .slice(0, 2);
      if (stableClasses.length > 0) {
        sel += '.' + stableClasses.map((c) => CSS.escape(c)).join('.');
      }
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(
          (child) => child.tagName === current.tagName
        );
        if (siblings.length > 1) {
          sel += `:nth-of-type(${siblings.indexOf(current) + 1})`;
        }
      }
      parts.unshift(sel);
      current = parent;
    }
    return parts.join(' > ');
  }

  function findSideQuestionPanelHeuristic() {
    // Look for a visible panel/tab/drawer whose header or aria-label mentions Side Question or /btw
    const candidates = document.querySelectorAll(
      'aside, section, [role="complementary"], [role="tabpanel"], [role="dialog"], div'
    );
    let best = null;
    let bestArea = Infinity;

    for (const el of candidates) {
      if (!isVisible(el)) continue;
      const aria = (el.getAttribute('aria-label') || '').toLowerCase();
      const testId = (el.getAttribute('data-testid') || '').toLowerCase();
      const hasInput = Boolean(
        el.querySelector('textarea, [contenteditable="true"], [role="textbox"]')
      );
      if (!hasInput) continue;

      const headerEl = el.querySelector('h1, h2, h3, h4, header, [role="tab"][aria-selected="true"]');
      const headerText = (headerEl?.textContent || '').toLowerCase();
      const placeholderText = (
        el.querySelector('textarea, [contenteditable="true"], [role="textbox"]')?.getAttribute(
          'placeholder'
        ) ||
        el.querySelector('textarea, [contenteditable="true"], [role="textbox"]')?.getAttribute(
          'aria-label'
        ) ||
        ''
      ).toLowerCase();

      const matchesKeyword =
        /side\s*question|btw|旁路|侧栏提问/.test(aria) ||
        /side.?question|btw/.test(testId) ||
        /side\s*question|btw/.test(headerText) ||
        /side\s*question|btw/.test(placeholderText);

      if (matchesKeyword) {
        const rect = el.getBoundingClientRect();
        const area = rect.width * rect.height;
        if (area < bestArea) {
          bestArea = area;
          best = el;
        }
      }
    }
    return best;
  }

  function findInputAndResponseInPanel(panel) {
    if (!panel) return { inputEl: null, responseEl: null };
    const inputEl = Array.from(
      panel.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')
    ).find(isVisible);

    // Response area is typically the largest scrollable child inside the panel that does not contain the input
    const scrollCandidates = Array.from(panel.querySelectorAll('div, section, ul')).filter((el) => {
      if (!isVisible(el)) return false;
      if (inputEl && (el.contains(inputEl) || inputEl.contains(el))) return false;
      const rect = el.getBoundingClientRect();
      return rect.height >= 60 && rect.width >= 150;
    });

    scrollCandidates.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    });

    return {
      inputEl: inputEl || null,
      responseEl: scrollCandidates[0] || panel,
    };
  }

  function setInputText(inputEl, text) {
    inputEl.focus();

    if (inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT') {
      const proto =
        inputEl.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (nativeSetter) {
        nativeSetter.call(inputEl, text);
      } else {
        inputEl.value = text;
      }
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    // Contenteditable / ProseMirror / Lexical / Slate style composer
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(inputEl);
    selection.removeAllRanges();
    selection.addRange(range);

    const inserted = document.execCommand && document.execCommand('insertText', false, text);
    if (!inserted) {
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

  function triggerSubmit(inputEl) {
    const formOrContainer =
      inputEl.closest('form') || inputEl.parentElement?.parentElement || document.body;

    // 1. Try finding an explicit enabled Send/Submit button nearby
    const buttons = Array.from(formOrContainer.querySelectorAll('button')).filter(
      (btn) => isVisible(btn) && !btn.disabled
    );
    const sendBtn = buttons.find((btn) => {
      const label = (
        btn.getAttribute('aria-label') ||
        btn.getAttribute('title') ||
        btn.textContent ||
        ''
      ).toLowerCase();
      return /send|submit|ask|发送|提问|提交/.test(label) || btn.type === 'submit';
    });

    if (sendBtn) {
      sendBtn.click();
      return;
    }

    // 2. Dispatch Enter keydown/keypress/keyup on the input
    const evtInit = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
    };
    inputEl.dispatchEvent(new KeyboardEvent('keydown', evtInit));
    inputEl.dispatchEvent(new KeyboardEvent('keypress', evtInit));
    inputEl.dispatchEvent(new KeyboardEvent('keyup', evtInit));
  }

  function extractLatestReply(responseEl, baselineText, sentPrompt) {
    if (!responseEl) return '';
    const raw = (responseEl.innerText || '').trim();
    if (!raw || raw === baselineText) return '';

    // Slice off the baseline content that existed before we sent this prompt
    let delta = raw;
    if (baselineText && raw.startsWith(baselineText)) {
      delta = raw.slice(baselineText.length).trim();
    } else if (baselineText) {
      // Find last overlapping chunk
      const tail = baselineText.slice(-80);
      const tailIdx = raw.lastIndexOf(tail);
      if (tailIdx !== -1) {
        delta = raw.slice(tailIdx + tail.length).trim();
      }
    }

    // Strip echoed user prompt at the beginning of delta if present
    const promptSnippet = sentPrompt.trim().slice(0, 60);
    if (promptSnippet) {
      const pIdx = delta.indexOf(promptSnippet);
      if (pIdx !== -1) {
        const afterPrompt = delta.slice(pIdx + sentPrompt.trim().length).trim();
        if (afterPrompt) {
          delta = afterPrompt;
        } else {
          // Still only shows user message, assistant hasn't started replying yet
          return '';
        }
      }
    }

    return delta.trim();
  }

  const SideQuestionBridge = {
    async resolveTargets() {
      const cal = await window.__AG_MARGIN_STORAGE__.loadCalibration();
      if (cal?.inputSelector && cal?.responseSelector) {
        const inputEl = document.querySelector(cal.inputSelector);
        const responseEl = document.querySelector(cal.responseSelector);
        if (isVisible(inputEl) && isVisible(responseEl)) {
          return { inputEl, responseEl, mode: 'calibrated' };
        }
      }

      const panel = findSideQuestionPanelHeuristic();
      if (panel) {
        const { inputEl, responseEl } = findInputAndResponseInPanel(panel);
        if (inputEl && responseEl) {
          return { inputEl, responseEl, mode: 'auto' };
        }
      }

      return { inputEl: null, responseEl: null, mode: 'none' };
    },

    async getStatus() {
      const { inputEl, responseEl, mode } = await this.resolveTargets();
      return {
        ready: Boolean(inputEl && responseEl),
        mode,
      };
    },

    async ask({ quoteText, question, history = [], onStream }) {
      const { inputEl, responseEl } = await this.resolveTargets();
      if (!inputEl || !responseEl) {
        throw new Error(
          '未检测到打开的 Side Question 面板。请先在页面中打开 Side Question，或点击右上角「校准」点选输入框和回答区。'
        );
      }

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

      setInputText(inputEl, composedPrompt);
      await new Promise((r) => setTimeout(r, 120));
      triggerSubmit(inputEl);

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
              // Check if a stop/cancel generating button is still visible
              const panel = responseEl.parentElement || document.body;
              const isStillGenerating = Array.from(panel.querySelectorAll('button')).some((b) => {
                if (!isVisible(b)) return false;
                const lbl = (b.getAttribute('aria-label') || b.textContent || '').toLowerCase();
                return /stop|cancel|停止/.test(lbl);
              });
              if (!isStillGenerating && lastReply) {
                finish(lastReply);
              } else if (Date.now() - startedAt > MAX_WAIT_MS) {
                finish(lastReply || '（获取回答超时，可在 Side Question 面板查看）');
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
          if (lastReply) {
            finish(lastReply);
          } else {
            finish(
              null,
              new Error(
                '等待 Side Question 回答超时。请确认 Side Question 已发送成功，或点击「校准」重新绑定回答区域。'
              )
            );
          }
        }, MAX_WAIT_MS);
      });
    },

    startCalibration({ onStep, onComplete, onCancel }) {
      let step = 1; // 1 = input, 2 = response container
      const picked = { inputSelector: '', responseSelector: '' };

      const overlay = document.createElement('div');
      overlay.id = 'ag-mn-calibrator-overlay';
      Object.assign(overlay.style, {
        position: 'fixed',
        pointerEvents: 'none',
        zIndex: '2147483646',
        border: '2px solid #8ab4f8',
        background: 'rgba(138, 180, 248, 0.14)',
        borderRadius: '6px',
        transition: 'all 60ms ease',
        display: 'none',
      });
      document.body.appendChild(overlay);

      const banner = document.createElement('div');
      banner.id = 'ag-mn-calibrator-banner';
      Object.assign(banner.style, {
        position: 'fixed',
        top: '16px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: '2147483647',
        padding: '10px 18px',
        borderRadius: '999px',
        background: '#1e1f20',
        color: '#e3e3e3',
        border: '1px solid rgba(138, 180, 248, 0.5)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '13px',
        fontWeight: '500',
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
      });
      document.body.appendChild(banner);

      const updateBanner = () => {
        banner.textContent =
          step === 1
            ? '步骤 1/2：请点击网页中的 Side Question 输入框（按 Esc 取消）'
            : '步骤 2/2：请点击网页中的 Side Question 回答显示区域（按 Esc 取消）';
        if (typeof onStep === 'function') onStep(step);
      };
      updateBanner();

      const cleanup = () => {
        document.removeEventListener('mousemove', onMouseMove, true);
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('keydown', onKeyDown, true);
        overlay.remove();
        banner.remove();
      };

      const onMouseMove = (e) => {
        const target = e.target;
        if (!target || target.closest(`#${HOST_ROOT_ID}`)) {
          overlay.style.display = 'none';
          return;
        }
        const rect = target.getBoundingClientRect();
        overlay.style.display = 'block';
        overlay.style.top = `${rect.top}px`;
        overlay.style.left = `${rect.left}px`;
        overlay.style.width = `${rect.width}px`;
        overlay.style.height = `${rect.height}px`;
      };

      const onClick = async (e) => {
        const target = e.target;
        if (!target || target.closest(`#${HOST_ROOT_ID}`)) return;
        e.preventDefault();
        e.stopPropagation();

        if (step === 1) {
          const inputCandidate =
            target.closest('textarea, [contenteditable="true"], [role="textbox"]') || target;
          picked.inputSelector = buildUniqueSelector(inputCandidate);
          step = 2;
          updateBanner();
        } else {
          picked.responseSelector = buildUniqueSelector(target);
          cleanup();
          await window.__AG_MARGIN_STORAGE__.saveCalibration(picked);
          if (typeof onComplete === 'function') onComplete(picked);
        }
      };

      const onKeyDown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          cleanup();
          if (typeof onCancel === 'function') onCancel();
        }
      };

      document.addEventListener('mousemove', onMouseMove, true);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKeyDown, true);
    },
  };

  window.__AG_SIDE_QUESTION_BRIDGE__ = SideQuestionBridge;
})();
