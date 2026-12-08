/**
 * Main Content Script Orchestrator for Antigravity Margin Notes (v2.0.0).
 * - Zero mutation of Antigravity's native UI (no Side Question panel opening/flicker)
 * - Delegates all Q&A to background.js -> Native Messaging host (agy CLI)
 * - Survives conversation switching seamlessly (in-flight & completed replies persist per convId)
 */
(() => {
  if (window.__AG_MARGIN_NOTES_INITIALIZED__) return;
  window.__AG_MARGIN_NOTES_INITIALIZED__ = true;

  const Storage = window.__AG_MARGIN_STORAGE__;
  const Anchor = window.__AG_MARGIN_ANCHOR__;
  const DrawerUI = window.__AG_MARGIN_DRAWER_UI__;

  if (!Storage || !Anchor || !DrawerUI) return;

  let currentConvId = Storage.getConversationId();
  let notes = [];
  let activeNoteId = null;
  let pendingSelection = null;

  /**
   * Extracts visible main conversation text as a fallback context in case
   * the local transcript.jsonl is not present on this machine.
   */
  function extractPageContext(maxChars = 16000) {
    const mainEl = document.querySelector('main') || document.body;
    if (!mainEl) return '';
    const clone = mainEl.cloneNode(true);
    clone
      .querySelectorAll('#ag-margin-notes-root, nav, aside, script, style, [aria-label="Message input"]')
      .forEach((el) => el.remove());
    const text = (clone.innerText || clone.textContent || '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return text.length > maxChars ? text.slice(-maxChars) : text;
  }

  const ui = new DrawerUI({
    onAskAboutSelection: () => handleCreateNoteFromSelection(),
    onSelectNote: (noteId, shouldScroll) => {
      activeNoteId = noteId;
      Anchor.setActiveHighlight(noteId);
      if (shouldScroll) {
        const found = Anchor.scrollToNote(noteId);
        if (!found) {
          ui.showToast('当前视图未找到该高亮文本（可能尚未滚动到该消息）');
        }
      }
      ui.renderNotes(notes, activeNoteId, false);
    },
    onDeleteNote: async (noteId) => {
      notes = notes.filter((n) => n.id !== noteId);
      Anchor.removeHighlight(noteId);
      if (activeNoteId === noteId) {
        activeNoteId = notes[0]?.id || null;
      }
      await persistNotes();
      ui.renderNotes(notes, activeNoteId, false);
    },
    onSubmitQuestion: (noteId, question) => handleAskQuestion(noteId, question),
    onBindFolder: () => handleBindFolder(),
    onOpenLink: (href) => handleOpenLink(href),
  });

  async function persistNotes() {
    const cleanNotes = notes.map(({ streamingText, ...rest }) => rest);
    await Storage.saveNotes(currentConvId, cleanNotes);
  }

  async function refreshStatus() {
    const [hostStatus, folderStatus] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'AG_MN_PING_HOST' }).catch(() => ({
        ok: false,
        hostInstalled: false,
        hasAgy: false,
      })),
      Storage.getProjectFolderStatus(),
    ]);
    ui.setStatus({ hostStatus, folderStatus });
  }

  async function loadConversation(convId, { collapseExisting = true } = {}) {
    currentConvId = convId;
    const [loadedNotes, inflightRes] = await Promise.all([
      Storage.loadNotes(convId),
      chrome.runtime.sendMessage({ type: 'AG_MN_GET_INFLIGHT', convId }).catch(() => ({ active: {} })),
    ]);

    const activeMap = inflightRes?.active || {};
    notes = loadedNotes.map((n) => {
      if (activeMap[n.id]) {
        return { ...n, isPending: true, streamingText: activeMap[n.id].partialText || '' };
      }
      return { ...n, isPending: false, streamingText: '' };
    });

    if (collapseExisting) {
      // Collapse historical notes by default (keep any currently streaming note visible)
      ui.collapseNotes(notes.filter((n) => !n.isPending).map((n) => n.id));
    }

    activeNoteId = notes[0]?.id || null;
    ui.renderNotes(notes, activeNoteId, false);
    Anchor.reanchorNotes(notes);
    // Retry re-anchoring as Antigravity SPA finishes rendering the switched conversation
    [350, 1000, 2200].forEach((delay) => {
      setTimeout(() => {
        if (currentConvId === convId && notes.length > 0) {
          Anchor.reanchorNotes(notes);
          if (activeNoteId) Anchor.setActiveHighlight(activeNoteId);
        }
      }, delay);
    });
    await refreshStatus();
  }

  async function handleCreateNoteFromSelection() {
    if (!pendingSelection) return;
    const { quote, range } = pendingSelection;
    pendingSelection = null;

    // Collapse older notes so the new note has clean focus at the top
    ui.collapseNotes(notes.map((n) => n.id));

    const noteId = `mn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const newNote = {
      id: noteId,
      createdAt: Date.now(),
      quote,
      messages: [],
      isPending: false,
      streamingText: '',
    };

    Anchor.highlightRange(range, noteId);
    window.getSelection()?.removeAllRanges();

    notes = [newNote, ...notes];
    activeNoteId = noteId;
    ui.expandNote(noteId);
    Anchor.setActiveHighlight(noteId);

    ui.open();
    ui.renderNotes(notes, activeNoteId, true);
    await persistNotes();
    await refreshStatus();
  }

  async function handleAskQuestion(noteId, question) {
    const note = notes.find((n) => n.id === noteId);
    if (!note || note.isPending) return;

    const originConvId = currentConvId;
    const priorHistory = [...(note.messages || [])];
    note.messages = [...priorHistory, { role: 'user', text: question, ts: Date.now() }];
    note.isPending = true;
    note.streamingText = '';

    // Persist immediately BEFORE firing async request so switching conversations never loses it
    await persistNotes();
    ui.renderNotes(notes, activeNoteId, false);

    const pageContext = extractPageContext();

    try {
      const res = await chrome.runtime.sendMessage({
        type: 'AG_MN_ASK',
        convId: originConvId,
        noteId,
        url: location.href,
        quoteText: note.quote.exact,
        question,
        history: priorHistory,
        pageContext,
      });

      if (!res?.ok) {
        if (currentConvId === originConvId) {
          await loadConversation(originConvId, { collapseExisting: false });
        }
      }
    } catch (err) {
      note.isPending = false;
      note.messages.push({
        role: 'error',
        text: err?.message || '无法连接到后台服务',
        ts: Date.now(),
      });
      if (currentConvId === originConvId) {
        await persistNotes();
        ui.renderNotes(notes, activeNoteId, true);
      }
    }
  }

  function parseFileLink(href) {
    try {
      const u = new URL(href);
      const filePath = decodeURIComponent(u.pathname);
      let startLine = null;
      let endLine = null;
      const m = (u.hash || '').match(/^#L(\d+)(?:-L?(\d+))?$/i);
      if (m) {
        startLine = Number(m[1]);
        endLine = m[2] ? Number(m[2]) : startLine;
      }
      return { filePath, startLine, endLine };
    } catch {
      return null;
    }
  }

  function tryOpenInNativeAntigravitySidePane(href, filePath) {
    // Check if Antigravity's main chat already has a native file button or anchor for this path
    const nativeBtn = Array.from(document.querySelectorAll('button[title], a[href]')).find((el) => {
      if (el.closest('#ag-margin-notes-root')) return false;
      const title = el.getAttribute('title') || '';
      const aHref = el.getAttribute('href') || '';
      return title === filePath || aHref === href || aHref === `file://${filePath}`;
    });
    if (nativeBtn) {
      ui.close();
      nativeBtn.click();
      return true;
    }
    return false;
  }

  async function handleOpenLink(href) {
    const raw = String(href || '').trim();
    if (!raw) return;

    if (/^(https?:\/\/|mailto:)/i.test(raw)) {
      const res = await chrome.runtime.sendMessage({ type: 'AG_MN_OPEN_URL', url: raw }).catch(() => null);
      if (!res?.ok) {
        ui.showToast(res?.error || '打开网页链接失败');
      }
      return;
    }

    if (/^file:\/\//i.test(raw)) {
      const parsed = parseFileLink(raw);
      if (!parsed?.filePath) return;

      // 1. Prefer Antigravity's native side-panel file opener when available in the conversation
      if (tryOpenInNativeAntigravitySidePane(raw, parsed.filePath)) {
        return;
      }

      // 2. Fallback: read via Native Host and display in the integrated side-pane File Viewer
      const res = await chrome.runtime
        .sendMessage({ type: 'AG_MN_READ_FILE', filePath: parsed.filePath })
        .catch(() => null);
      if (res?.ok) {
        ui.showFilePreview({
          fileName: res.fileName,
          filePath: res.filePath,
          content: res.content,
          truncated: res.truncated,
          startLine: parsed.startLine,
          endLine: parsed.endLine,
        });
      } else {
        ui.showToast(res?.error || '无法读取该本地文件');
      }
    }
  }

  async function handleBindFolder() {
    try {
      const folderName = await Storage.bindProjectFolder();
      await persistNotes();
      await refreshStatus();
      ui.showToast(`已绑定本地目录：${folderName}（自动同步 .json 与 .md）`);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        ui.showToast(err?.message || '绑定目录失败', 4500);
      }
    }
  }

  // Selection listener for floating "Ask about it" pill
  let selectionTimer = null;
  function scheduleSelectionCheck() {
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => {
      const captured = Anchor.captureSelection();
      if (captured) {
        pendingSelection = captured;
        ui.showAskPill(captured.rect);
      } else {
        pendingSelection = null;
        ui.hideAskPill();
      }
    }, 50);
  }

  document.addEventListener('mouseup', scheduleSelectionCheck, true);
  document.addEventListener('pointerup', scheduleSelectionCheck, true);
  document.addEventListener(
    'keyup',
    (e) => {
      if (e.shiftKey || e.key === 'Shift' || e.key?.startsWith('Arrow')) {
        scheduleSelectionCheck();
      }
    },
    true
  );

  let pointerDownInfo = null;

  function isEventInsideHost(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    for (const node of path) {
      if (node?.id === 'ag-margin-notes-root') return true;
    }
    return Boolean(
      e.target?.id === 'ag-margin-notes-root' || e.target?.closest?.('#ag-margin-notes-root')
    );
  }

  function isEventOnHighlight(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    for (const node of path) {
      if (node?.classList?.contains?.('ag-mn-highlight')) return true;
    }
    return Boolean(e.target?.closest?.('mark.ag-mn-highlight'));
  }

  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isTrusted) return;
      const insideHost = isEventInsideHost(e);
      pointerDownInfo = {
        x: e.clientX,
        y: e.clientY,
        button: e.button,
        insideHost,
        prevSel: (window.getSelection()?.toString() || '').trim(),
      };
      if (!insideHost) {
        ui.hideAskPill();
      }
    },
    true
  );

  window.addEventListener(
    'pointerup',
    (e) => {
      const down = pointerDownInfo;
      pointerDownInfo = null;
      if (!ui.isOpen || !e.isTrusted) return;
      if (e.button !== 0) return;
      if (down?.insideHost || isEventInsideHost(e)) return;
      if (isEventOnHighlight(e)) return;

      if (down) {
        const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        if (dist > 8) return;
      }

      setTimeout(() => {
        if (!ui.isOpen) return;
        const curSel = (window.getSelection()?.toString() || '').trim();
        const isNewSelection = curSel.length >= 2 && curSel !== (down?.prevSel || '');
        if (isNewSelection) return;
        ui.close();
      }, 30);
    },
    true
  );

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && ui.isOpen) {
        ui.close();
      }
    },
    true
  );

  // Click on any anchored highlight in the main chat opens, expands, and focuses that note
  document.addEventListener('click', (e) => {
    const mark = e.target?.closest?.('mark.ag-mn-highlight');
    if (!mark) return;
    const noteId = mark.dataset.agMnId;
    if (!noteId) return;
    activeNoteId = noteId;
    Anchor.setActiveHighlight(noteId);
    ui.expandNote(noteId);
    ui.open();
    ui.renderNotes(notes, activeNoteId, false);
  });

  // Re-anchor highlights when SPA renders new DOM nodes or user scrolls virtualized messages
  let reanchorTimer = null;
  function scheduleReanchor(delay = 350) {
    clearTimeout(reanchorTimer);
    reanchorTimer = setTimeout(() => {
      if (notes.length > 0) {
        Anchor.reanchorNotes(notes);
        if (activeNoteId) Anchor.setActiveHighlight(activeNoteId);
      }
    }, delay);
  }

  const domObserver = new MutationObserver(() => scheduleReanchor(400));
  domObserver.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('scroll', () => scheduleReanchor(300), true);

  // Detect SPA conversation route changes
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      const nextConvId = Storage.getConversationId();
      if (nextConvId !== currentConvId) {
        loadConversation(nextConvId);
      }
    }
  }, 600);

  // Listen for background streaming updates & popup toggle commands
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'AG_MN_TOGGLE_DRAWER') {
      ui.toggle();
      sendResponse({ ok: true, isOpen: ui.isOpen });
      return;
    }

    if (msg?.type === 'AG_MN_GET_STATE') {
      sendResponse({ ok: true, count: notes.length, convId: currentConvId });
      return;
    }

    if (msg?.type === 'AG_MN_STREAM_UPDATE') {
      if (msg.convId !== currentConvId) return;
      if (msg.done) {
        // Reload authoritative persisted notes without re-collapsing the active note
        loadConversation(currentConvId, { collapseExisting: false }).then(() => {
          if (msg.noteId) {
            activeNoteId = msg.noteId;
            ui.expandNote(msg.noteId);
            ui.renderNotes(notes, activeNoteId, true);
          }
        });
      } else {
        const note = notes.find((n) => n.id === msg.noteId);
        if (note) {
          note.isPending = true;
          note.streamingText = msg.partialText || '';
          ui.renderNotes(notes, activeNoteId, false);
        }
      }
    }
  });

  // Initial load
  loadConversation(currentConvId);
})();
