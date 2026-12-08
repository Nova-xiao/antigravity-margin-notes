/**
 * Highlight Anchoring Engine (TextQuoteSelector).
 * - Captures exact + prefix + suffix quote metadata from Selection
 * - Safely wraps cross-node text ranges with <mark class="ag-mn-highlight">
 * - Re-anchors persisted notes when SPA re-renders or switches conversations
 */
(() => {
  const HIGHLIGHT_CLASS = 'ag-mn-highlight';
  const PULSE_CLASS = 'ag-mn-highlight-pulse';
  const ACTIVE_CLASS = 'ag-mn-highlight-active';
  const HOST_ROOT_ID = 'ag-margin-notes-root';

  function isIgnoredNode(node) {
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el) return true;
    if (el.closest(`#${HOST_ROOT_ID}`)) return true;
    if (el.closest('script, style, noscript, textarea, input, select, button, [contenteditable="true"]')) {
      return true;
    }
    return false;
  }

  function getTextNodesIn(root) {
    const nodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (isIgnoredNode(node)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let current;
    while ((current = walker.nextNode())) {
      nodes.push(current);
    }
    return nodes;
  }

  function buildFlatTextIndex(root = document.body) {
    const textNodes = getTextNodesIn(root);
    let fullText = '';
    const segments = [];
    for (const node of textNodes) {
      const start = fullText.length;
      const val = node.nodeValue;
      fullText += val;
      segments.push({ node, start, end: fullText.length });
    }

    // Also build a whitespace-stripped compact index with char-to-raw-offset mapping
    // so multi-line / cross-block selections re-anchor reliably after SPA re-renders
    let compactText = '';
    const compactToRaw = [];
    for (let i = 0; i < fullText.length; i++) {
      const ch = fullText[i];
      if (!/\s/.test(ch)) {
        compactText += ch;
        compactToRaw.push(i);
      }
    }

    return { fullText, segments, compactText, compactToRaw };
  }

  function wrapRangeOffsets(segments, startOffset, endOffset, noteId) {
    const createdMarks = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg.end <= startOffset) continue;
      if (seg.start >= endOffset) break;

      const localStart = Math.max(0, startOffset - seg.start);
      const localEnd = Math.min(seg.node.nodeValue.length, endOffset - seg.start);
      if (localEnd <= localStart) continue;

      const textNode = seg.node;
      // Avoid double-wrapping if already inside the same note mark
      if (textNode.parentElement?.closest(`mark.${HIGHLIGHT_CLASS}[data-ag-mn-id="${noteId}"]`)) {
        continue;
      }

      try {
        let targetNode = textNode;
        if (localStart > 0) {
          targetNode = targetNode.splitText(localStart);
        }
        if (localEnd - localStart < targetNode.nodeValue.length) {
          targetNode.splitText(localEnd - localStart);
        }
        const mark = document.createElement('mark');
        mark.className = HIGHLIGHT_CLASS;
        mark.dataset.agMnId = noteId;
        mark.title = '点击查看批注';
        targetNode.parentNode.insertBefore(mark, targetNode);
        mark.appendChild(targetNode);
        createdMarks.push(mark);
      } catch (err) {
        console.warn('[MarginNotes] Failed wrapping text node:', err);
      }
    }
    return createdMarks;
  }

  function locateQuoteRange(index, quote) {
    const exact = quote?.exact;
    if (!exact) return null;

    const { fullText, compactText, compactToRaw } = index;
    const prefix = quote.prefix || '';
    const suffix = quote.suffix || '';

    // 1. Exact raw text match (with prefix/suffix disambiguation)
    if (prefix || suffix) {
      const idx = fullText.indexOf(prefix + exact + suffix);
      if (idx !== -1) return { start: idx + prefix.length, end: idx + prefix.length + exact.length };
    }
    if (prefix) {
      const idx = fullText.indexOf(prefix + exact);
      if (idx !== -1) return { start: idx + prefix.length, end: idx + prefix.length + exact.length };
    }
    if (suffix) {
      const idx = fullText.indexOf(exact + suffix);
      if (idx !== -1) return { start: idx, end: idx + exact.length };
    }
    const rawIdx = fullText.indexOf(exact);
    if (rawIdx !== -1) {
      return { start: rawIdx, end: rawIdx + exact.length };
    }

    // 2. Whitespace-insensitive compact match (handles cross-paragraph / list / span selections)
    const compactExact = exact.replace(/\s+/g, '');
    if (!compactExact) return null;

    const compactPrefix = prefix.replace(/\s+/g, '').slice(-24);
    const compactSuffix = suffix.replace(/\s+/g, '').slice(0, 24);

    let cIdx = -1;
    if (compactPrefix || compactSuffix) {
      const found = compactText.indexOf(compactPrefix + compactExact + compactSuffix);
      if (found !== -1) cIdx = found + compactPrefix.length;
    }
    if (cIdx === -1 && compactPrefix) {
      const found = compactText.indexOf(compactPrefix + compactExact);
      if (found !== -1) cIdx = found + compactPrefix.length;
    }
    if (cIdx === -1 && compactSuffix) {
      const found = compactText.indexOf(compactExact + compactSuffix);
      if (found !== -1) cIdx = found;
    }
    if (cIdx === -1) {
      cIdx = compactText.indexOf(compactExact);
    }

    if (cIdx === -1) return null;
    const rawStart = compactToRaw[cIdx];
    const rawEnd = compactToRaw[cIdx + compactExact.length - 1] + 1;
    if (typeof rawStart !== 'number' || typeof rawEnd !== 'number') return null;
    return { start: rawStart, end: rawEnd };
  }

  const MarginAnchor = {
    captureSelection() {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;

      const range = sel.getRangeAt(0);
      if (isIgnoredNode(range.commonAncestorContainer)) return null;

      const exact = sel.toString().trim();
      if (!exact || exact.length < 2) return null;

      // For multi-line selections, anchor the floating pill near the last selected line
      // so it stays close to the user's cursor rather than jumping to the top of a paragraph
      const clientRects = Array.from(range.getClientRects()).filter(
        (r) => r.width > 0 && r.height > 0
      );
      const rect =
        clientRects.length > 0
          ? clientRects[clientRects.length - 1]
          : range.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) return null;

      // Build surrounding prefix/suffix context from ancestor block
      const blockEl =
        (range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement
        )?.closest('article, [role="article"], main, section, div') || document.body;

      const blockText = blockEl.textContent || '';
      const foundIdx = blockText.indexOf(exact);
      const prefix = foundIdx > 0 ? blockText.slice(Math.max(0, foundIdx - 40), foundIdx) : '';
      const suffix =
        foundIdx !== -1
          ? blockText.slice(foundIdx + exact.length, foundIdx + exact.length + 40)
          : '';

      return {
        quote: { exact, prefix, suffix },
        rect: {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
        },
        range: range.cloneRange(),
      };
    },

    highlightRange(range, noteId) {
      if (!range) return false;
      const root =
        range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement;
      if (!root) return false;

      const textNodes = getTextNodesIn(root);
      const created = [];
      for (const node of textNodes) {
        if (!range.intersectsNode(node)) continue;
        const localStart = node === range.startContainer ? range.startOffset : 0;
        const localEnd =
          node === range.endContainer ? range.endOffset : node.nodeValue.length;
        if (localEnd <= localStart) continue;

        try {
          let target = node;
          if (localStart > 0) {
            target = target.splitText(localStart);
          }
          if (localEnd - localStart < target.nodeValue.length) {
            target.splitText(localEnd - localStart);
          }
          const mark = document.createElement('mark');
          mark.className = HIGHLIGHT_CLASS;
          mark.dataset.agMnId = noteId;
          mark.title = '点击查看批注';
          target.parentNode.insertBefore(mark, target);
          mark.appendChild(target);
          created.push(mark);
        } catch (err) {
          console.warn('[MarginNotes] highlightRange error:', err);
        }
      }
      return created.length > 0;
    },

    reanchorNotes(notes) {
      if (!Array.isArray(notes) || notes.length === 0) return;

      const missing = notes.filter(
        (n) => !document.querySelector(`mark.${HIGHLIGHT_CLASS}[data-ag-mn-id="${n.id}"]`)
      );
      if (missing.length === 0) return;

      for (const note of missing) {
        // Rebuild index per note because splitText mutates DOM text nodes
        const index = buildFlatTextIndex(document.body);
        if (!index.fullText) return;
        const rangeOffsets = locateQuoteRange(index, note.quote);
        if (!rangeOffsets) continue;
        wrapRangeOffsets(index.segments, rangeOffsets.start, rangeOffsets.end, note.id);
      }
    },

    removeHighlight(noteId) {
      const marks = document.querySelectorAll(
        `mark.${HIGHLIGHT_CLASS}[data-ag-mn-id="${noteId}"]`
      );
      marks.forEach((mark) => {
        const parent = mark.parentNode;
        if (!parent) return;
        while (mark.firstChild) {
          parent.insertBefore(mark.firstChild, mark);
        }
        parent.removeChild(mark);
        parent.normalize();
      });
    },

    setActiveHighlight(noteId) {
      document
        .querySelectorAll(`mark.${ACTIVE_CLASS}`)
        .forEach((el) => el.classList.remove(ACTIVE_CLASS));
      if (!noteId) return;
      document
        .querySelectorAll(`mark.${HIGHLIGHT_CLASS}[data-ag-mn-id="${noteId}"]`)
        .forEach((el) => el.classList.add(ACTIVE_CLASS));
    },

    scrollToNote(noteId) {
      const firstMark = document.querySelector(
        `mark.${HIGHLIGHT_CLASS}[data-ag-mn-id="${noteId}"]`
      );
      if (!firstMark) return false;

      firstMark.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const allMarks = document.querySelectorAll(
        `mark.${HIGHLIGHT_CLASS}[data-ag-mn-id="${noteId}"]`
      );
      allMarks.forEach((m) => {
        m.classList.remove(PULSE_CLASS);
        // Trigger reflow
        void m.offsetWidth;
        m.classList.add(PULSE_CLASS);
        setTimeout(() => m.classList.remove(PULSE_CLASS), 1600);
      });
      return true;
    },
  };

  window.__AG_MARGIN_ANCHOR__ = MarginAnchor;
})();
