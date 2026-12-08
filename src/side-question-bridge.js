/**
 * Side Question Bridge (Plan B - Seamless Replacement Mode).
 * Bridges Margin Notes prompts directly to Antigravity Web's native Side Question (/btw)
 * WITHOUT requiring the user to manually keep the native Side Question panel open:
 *
 * - Auto-opens the native Side Question panel silently when a question is asked
 * - Visually cloaks the native panel during execution (no visual clutter/flash)
 * - Streams the live response into the anchored Margin Notes card
 * - Auto-closes the native Side Question panel when finished
 * - Includes a guided 3-step Element Calibrator (Open button -> Input -> Response area)
 */
(() => {
  const HOST_ROOT_ID = 'ag-margin-notes-root';

  function isVisible(el, ignoreOpacity = false) {
    if (!el || !el.isConnected) return false;
    if (el.closest(`#${HOST_ROOT_ID}`)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (!ignoreOpacity && style.opacity === '0') return false;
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

  function findLowestCommonAncestor(a, b) {
    if (!a || !b) return null;
    const ancestors = new Set();
    let cur = a;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      ancestors.add(cur);
      cur = cur.parentElement;
    }
    cur = b;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      if (ancestors.has(cur)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function isSafePanelToCloak(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    const rect = el.getBoundingClientRect();
    // Never cloak something covering almost the entire viewport width (e.g. main app shell)
    if (rect.width > window.innerWidth * 0.78 && rect.height > window.innerHeight * 0.78) {
      return false;
    }
    return true;
  }

  function findOpenButtonHeuristic() {
    const controls = document.querySelectorAll('button, [role="button"], [role="tab"]');
    for (const el of controls) {
      if (!isVisible(el)) continue;
      const text = [
        el.getAttribute('aria-label') || '',
        el.getAttribute('title') || '',
        el.getAttribute('data-testid') || '',
        el.textContent || '',
      ]
        .join(' ')
        .toLowerCase();
      if (/side\s*question|btw|旁路|侧栏提问/.test(text)) {
        return el;
      }
    }
    return null;
  }

  function findSideQuestionPanelHeuristic() {
    const candidates = document.querySelectorAll(
      'aside, section, [role="complementary"], [role="tabpanel"], [role="dialog"], div'
    );
    let best = null;
    let bestArea = Infinity;

    for (const el of candidates) {
      if (!isVisible(el, true)) continue;
      const aria = (el.getAttribute('aria-label') || '').toLowerCase();
      const testId = (el.getAttribute('data-testid') || '').toLowerCase();
      const hasInput = Boolean(
        el.querySelector('textarea, [contenteditable="true"], [role="textbox"]')
      );
      if (!hasInput) continue;

      const headerEl = el.querySelector('h1, h2, h3, h4, header, [role="tab"][aria-selected="true"]');
      const headerText = (headerEl?.textContent || '').toLowerCase();
      const inputCandidate = el.querySelector(
        'textarea, [contenteditable="true"], [role="textbox"]'
      );
      const placeholderText = (
        inputCandidate?.getAttribute('placeholder') ||
        inputCandidate?.getAttribute('aria-label') ||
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
    ).find((el) => isVisible(el, true));

    const scrollCandidates = Array.from(panel.querySelectorAll('div, section, ul')).filter((el) => {
      if (!isVisible(el, true)) return false;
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

  function findCloseButtonInPanel(panel) {
    if (!panel) return null;
    const buttons = Array.from(panel.querySelectorAll('button, [role="button"]')).filter((b) =>
      isVisible(b, true)
    );
    return (
      buttons.find((b) => {
        const lbl = [
          b.getAttribute('aria-label') || '',
          b.getAttribute('title') || '',
          b.textContent || '',
        ]
          .join(' ')
          .toLowerCase();
        return /\bclose\b|dismiss|关闭|收起|^×$|^✕$|^x$/.test(lbl.trim());
      }) || null
    );
  }

  function cloakPanel(panelEl) {
    if (!isSafePanelToCloak(panelEl)) return () => {};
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

    const buttons = Array.from(formOrContainer.querySelectorAll('button')).filter(
      (btn) => isVisible(btn, true) && !btn.disabled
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

    const promptSnippet = sentPrompt.trim().slice(0, 60);
    if (promptSnippet) {
      const pIdx = delta.indexOf(promptSnippet);
      if (pIdx !== -1) {
        const afterPrompt = delta.slice(pIdx + sentPrompt.trim().length).trim();
        if (afterPrompt) {
          delta = afterPrompt;
        } else {
          return '';
        }
      }
    }

    return delta.trim();
  }

  const SideQuestionBridge = {
    async resolveOpenButton() {
      const cal = await window.__AG_MARGIN_STORAGE__.loadCalibration();
      if (cal?.openButtonSelector) {
        const btn = document.querySelector(cal.openButtonSelector);
        if (isVisible(btn)) return { btn, mode: 'calibrated' };
      }
      const heuristicBtn = findOpenButtonHeuristic();
      if (heuristicBtn) return { btn: heuristicBtn, mode: 'auto' };
      return { btn: null, mode: 'none' };
    },

    async resolveTargets() {
      const cal = await window.__AG_MARGIN_STORAGE__.loadCalibration();
      if (cal?.inputSelector && cal?.responseSelector) {
        const inputEl = document.querySelector(cal.inputSelector);
        const responseEl = document.querySelector(cal.responseSelector);
        if (isVisible(inputEl, true) && isVisible(responseEl, true)) {
          const panelEl =
            (cal.panelSelector && document.querySelector(cal.panelSelector)) ||
            findLowestCommonAncestor(inputEl, responseEl);
          return { inputEl, responseEl, panelEl, mode: 'calibrated' };
        }
      }

      const panelEl = findSideQuestionPanelHeuristic();
      if (panelEl) {
        const { inputEl, responseEl } = findInputAndResponseInPanel(panelEl);
        if (inputEl && responseEl) {
          return { inputEl, responseEl, panelEl, mode: 'auto' };
        }
      }

      return { inputEl: null, responseEl: null, panelEl: null, mode: 'none' };
    },

    async ensurePanelReady() {
      let targets = await this.resolveTargets();
      if (targets.inputEl && targets.responseEl) {
        return { ...targets, autoOpened: false, openBtn: null };
      }

      const { btn } = await this.resolveOpenButton();
      if (!btn) {
        return { inputEl: null, responseEl: null, panelEl: null, autoOpened: false, openBtn: null };
      }

      btn.click();

      // Wait up to 2.5s for the Side Question panel DOM to mount
      const deadline = Date.now() + 2500;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 120));
        targets = await this.resolveTargets();
        if (targets.inputEl && targets.responseEl) {
          return { ...targets, autoOpened: true, openBtn: btn };
        }
      }

      return { inputEl: null, responseEl: null, panelEl: null, autoOpened: true, openBtn: btn };
    },

    closePanel(panelEl, openBtn) {
      const closeBtn = findCloseButtonInPanel(panelEl);
      if (closeBtn) {
        closeBtn.click();
        return;
      }
      if (openBtn && isVisible(openBtn)) {
        openBtn.click();
      }
    },

    async getStatus() {
      const { inputEl, responseEl, mode } = await this.resolveTargets();
      if (inputEl && responseEl) {
        return { ready: true, mode };
      }
      const { btn, mode: btnMode } = await this.resolveOpenButton();
      if (btn) {
        return {
          ready: true,
          mode: btnMode === 'calibrated' ? 'calibrated-standby' : 'auto-standby',
        };
      }
      return { ready: false, mode: 'none' };
    },

    async ask({ quoteText, question, history = [], onStream }) {
      const { inputEl, responseEl, panelEl, autoOpened, openBtn } = await this.ensurePanelReady();
      if (!inputEl || !responseEl) {
        throw new Error(
          '未能自动唤起 Side Question。请点击右上角「校准」绑定一次入口按钮、输入框和回答区，之后即可全自动无感运行。'
        );
      }

      // Visually cloak the native Side Question panel if we auto-opened it, so Margin Notes replaces it cleanly
      const uncloak = autoOpened ? cloakPanel(panelEl) : () => {};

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

          if (autoOpened) {
            this.closePanel(panelEl, openBtn);
            setTimeout(() => uncloak(), 150);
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
              const container = panelEl || responseEl.parentElement || document.body;
              const isStillGenerating = Array.from(container.querySelectorAll('button')).some(
                (b) => {
                  if (!isVisible(b, true)) return false;
                  const lbl = (b.getAttribute('aria-label') || b.textContent || '').toLowerCase();
                  return /stop|cancel|停止/.test(lbl);
                }
              );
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
          if (lastReply) {
            finish(lastReply);
          } else {
            finish(
              null,
              new Error('等待回答超时。请点击「校准」重新绑定 Side Question 元素后再试。')
            );
          }
        }, MAX_WAIT_MS);
      });
    },

    startCalibration({ onStep, onComplete, onCancel }) {
      let step = 1; // 1 = open button (can skip), 2 = input, 3 = response container
      const picked = {
        openButtonSelector: '',
        inputSelector: '',
        responseSelector: '',
        panelSelector: '',
      };
      let pickedInputEl = null;
      let pickedOpenBtn = null;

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
      const bannerText = document.createElement('span');
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.textContent = '退出';
      Object.assign(cancelBtn.style, {
        border: '1px solid rgba(255,255,255,0.2)',
        background: 'rgba(255,255,255,0.08)',
        color: '#e3e3e3',
        borderRadius: '999px',
        padding: '3px 10px',
        fontSize: '12px',
        cursor: 'pointer',
      });
      banner.appendChild(bannerText);
      banner.appendChild(cancelBtn);
      document.body.appendChild(banner);

      const updateBanner = () => {
        if (step === 1) {
          bannerText.textContent =
            '步骤 1/3：请点击「打开 Side Question」的按钮（如已打开按 S 跳过）';
        } else if (step === 2) {
          bannerText.textContent = '步骤 2/3：请点击 Side Question 的输入框';
        } else {
          bannerText.textContent = '步骤 3/3：请点击 Side Question 的回答显示区域';
        }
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

      cancelBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        cleanup();
        if (typeof onCancel === 'function') onCancel();
      });

      const onMouseMove = (e) => {
        const target = e.target;
        if (!target || target.closest(`#${HOST_ROOT_ID}`) || target.closest('#ag-mn-calibrator-banner')) {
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
        if (!target || target.closest(`#${HOST_ROOT_ID}`) || target.closest('#ag-mn-calibrator-banner')) {
          return;
        }

        if (step === 1) {
          // Record the open button and let the native click actually open the panel for steps 2 & 3!
          const btnCandidate = target.closest('button, [role="button"], [role="tab"]') || target;
          picked.openButtonSelector = buildUniqueSelector(btnCandidate);
          pickedOpenBtn = btnCandidate;
          step = 2;
          updateBanner();
          return;
        }

        e.preventDefault();
        e.stopPropagation();

        if (step === 2) {
          const inputCandidate =
            target.closest('textarea, [contenteditable="true"], [role="textbox"]') || target;
          picked.inputSelector = buildUniqueSelector(inputCandidate);
          pickedInputEl = inputCandidate;
          step = 3;
          updateBanner();
        } else {
          picked.responseSelector = buildUniqueSelector(target);
          const lca = findLowestCommonAncestor(pickedInputEl, target);
          if (isSafePanelToCloak(lca)) {
            picked.panelSelector = buildUniqueSelector(lca);
          }
          cleanup();
          await window.__AG_MARGIN_STORAGE__.saveCalibration(picked);
          // Auto-close native Side Question panel right after calibration so Margin Notes takes over cleanly
          if (pickedOpenBtn) {
            setTimeout(() => this.closePanel(lca, pickedOpenBtn), 150);
          }
          if (typeof onComplete === 'function') onComplete(picked);
        }
      };

      const onKeyDown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          cleanup();
          if (typeof onCancel === 'function') onCancel();
        } else if (step === 1 && (e.key === 's' || e.key === 'S')) {
          e.preventDefault();
          step = 2;
          updateBanner();
        }
      };

      document.addEventListener('mousemove', onMouseMove, true);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKeyDown, true);
    },
  };

  window.__AG_SIDE_QUESTION_BRIDGE__ = SideQuestionBridge;
})();
