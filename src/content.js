/**
 * Main Content Script Orchestrator for Antigravity Margin Notes.
 */
(() => {
  if (window.__AG_MARGIN_NOTES_INITIALIZED__) return;
  window.__AG_MARGIN_NOTES_INITIALIZED__ = true;

  const Storage = window.__AG_MARGIN_STORAGE__;
  const Anchor = window.__AG_MARGIN_ANCHOR__;
  const Bridge = window.__AG_SIDE_QUESTION_BRIDGE__;
  const DrawerUI = window.__AG_MARGIN_DRAWER_UI__;

  if (!Storage || !Anchor || !Bridge || !DrawerUI) return;

  let currentConvId = Storage.getConversationId();
  let notes = [];
  let activeNoteId = null;
  let pendingSelection = null;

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
    onCalibrate: () => handleCalibrate(),
    onBindFolder: () => handleBindFolder(),
  });

  async function persistNotes() {
    const cleanNotes = notes.map(({ isPending, ...rest }) => rest);
    await Storage.saveNotes(currentConvId, cleanNotes);
  }

  async function refreshStatus() {
    const [bridgeStatus, folderStatus] = await Promise.all([
      Bridge.getStatus(),
      Storage.getProjectFolderStatus(),
    ]);
    ui.setStatus({ bridgeStatus, folderStatus });
  }

  async function loadConversation(convId) {
    currentConvId = convId;
    notes = await Storage.loadNotes(convId);
    activeNoteId = notes[0]?.id || null;
    ui.renderNotes(notes, activeNoteId, false);
    Anchor.reanchorNotes(notes);
    await refreshStatus();
  }

  async function handleCreateNoteFromSelection() {
    if (!pendingSelection) return;
    const { quote, range } = pendingSelection;
    pendingSelection = null;

    const noteId = `mn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const newNote = {
      id: noteId,
      createdAt: Date.now(),
      quote,
      messages: [],
      isPending: false,
    };

    Anchor.highlightRange(range, noteId);
    window.getSelection()?.removeAllRanges();

    notes = [newNote, ...notes];
    activeNoteId = noteId;
    Anchor.setActiveHighlight(noteId);

    ui.open();
    ui.renderNotes(notes, activeNoteId, true);
    await persistNotes();
    await refreshStatus();
  }

  async function handleAskQuestion(noteId, question) {
    const note = notes.find((n) => n.id === noteId);
    if (!note || note.isPending) return;

    const priorHistory = [...(note.messages || [])];
    note.messages = [...priorHistory, { role: 'user', text: question, ts: Date.now() }];
    note.isPending = true;
    ui.renderNotes(notes, activeNoteId, false);

    // Reserve an assistant message slot for live streaming updates
    let streamMsg = null;

    try {
      const finalReply = await Bridge.ask({
        quoteText: note.quote.exact,
        question,
        history: priorHistory,
        onStream: (partial) => {
          if (!streamMsg) {
            streamMsg = { role: 'assistant', text: partial, ts: Date.now() };
            note.messages.push(streamMsg);
          } else {
            streamMsg.text = partial;
          }
          ui.renderNotes(notes, activeNoteId, false);
        },
      });

      if (!streamMsg) {
        note.messages.push({ role: 'assistant', text: finalReply, ts: Date.now() });
      } else {
        streamMsg.text = finalReply;
      }
    } catch (err) {
      note.messages.push({
        role: 'error',
        text: err?.message || '通过 Side Question 获取回答失败',
        ts: Date.now(),
      });
    } finally {
      note.isPending = false;
      await persistNotes();
      ui.renderNotes(notes, activeNoteId, true);
      await refreshStatus();
    }
  }

  function handleCalibrate() {
    ui.close();
    Bridge.startCalibration({
      onComplete: async () => {
        ui.open();
        await refreshStatus();
        ui.showToast('Side Question 校准成功，现在可以直接划词提问了');
      },
      onCancel: () => {
        ui.open();
      },
    });
  }

  async function handleBindFolder() {
    const status = await Storage.getProjectFolderStatus();
    try {
      if (status.bound && !status.granted) {
        const ok = await Storage.reauthorizeProjectFolder();
        if (ok) {
          await persistNotes();
          await refreshStatus();
          ui.showToast(`已恢复项目目录同步：${status.name}`);
          return;
        }
      }
      const folderName = await Storage.bindProjectFolder();
      await persistNotes();
      await refreshStatus();
      ui.showToast(`已绑定项目目录：${folderName}（将同步 .json 与 .md）`);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        ui.showToast(err?.message || '绑定目录失败');
      }
    }
  }

  // Selection listener for floating "Ask about it" pill (capture phase so host app cannot swallow it)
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
    return Boolean(e.target?.id === 'ag-margin-notes-root' || e.target?.closest?.('#ag-margin-notes-root'));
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

  // Smart auto-collapse when single-clicking on the Antigravity page outside the drawer
  window.addEventListener(
    'pointerup',
    (e) => {
      const down = pointerDownInfo;
      pointerDownInfo = null;
      if (!ui.isOpen || !e.isTrusted) return;
      if (e.button !== 0) return;
      if (down?.insideHost || isEventInsideHost(e)) return;
      if (isEventOnHighlight(e)) return;

      // Ignore drag-to-select gestures
      if (down) {
        const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        if (dist > 8) return;
      }

      // Check shortly after pointerup so double-click word selection can settle,
      // while stale selections from earlier don't block single-click collapse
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
      if (e.key === 'Escape' && ui.isOpen && !document.getElementById('ag-mn-calibrator-banner')) {
        ui.close();
      }
    },
    true
  );

  // If the Antigravity chat canvas is rendered inside an iframe, clicking inside it blurs the top window
  window.addEventListener('blur', () => {
    if (!ui.isOpen) return;
    setTimeout(() => {
      if (!ui.isOpen) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'IFRAME' || activeTag === 'WEBVIEW') {
        ui.close();
      }
    }, 0);
  });

  // Click on any anchored highlight in the main chat opens and focuses that note
  document.addEventListener('click', (e) => {
    const mark = e.target?.closest?.('mark.ag-mn-highlight');
    if (!mark) return;
    const noteId = mark.dataset.agMnId;
    if (!noteId) return;
    activeNoteId = noteId;
    Anchor.setActiveHighlight(noteId);
    ui.open();
    ui.renderNotes(notes, activeNoteId, false);
  });

  // Re-anchor highlights when SPA renders new DOM nodes
  let reanchorTimer = null;
  const domObserver = new MutationObserver(() => {
    clearTimeout(reanchorTimer);
    reanchorTimer = setTimeout(() => {
      if (notes.length > 0) {
        Anchor.reanchorNotes(notes);
      }
    }, 500);
  });
  domObserver.observe(document.body, { childList: true, subtree: true });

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
  }, 800);

  // Periodically refresh Side Question detection status while drawer is open
  setInterval(() => {
    if (ui.isOpen) {
      refreshStatus();
    }
  }, 3500);

  // Listen for toggle command from popup
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'AG_MN_TOGGLE_DRAWER') {
      ui.toggle();
      sendResponse({ ok: true, isOpen: ui.isOpen });
    } else if (msg?.type === 'AG_MN_GET_STATE') {
      sendResponse({ ok: true, count: notes.length, convId: currentConvId });
    }
  });

  // Initial load
  loadConversation(currentConvId);
})();
