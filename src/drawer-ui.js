/**
 * Shadow-DOM isolated UI for Antigravity Margin Notes.
 * - Auto-adapts to Antigravity's Light / Dark theme and font stack
 * - Floating "Ask about it" selection pill
 * - Collapsible right-side drawer with Word-style anchored note cards
 */
(() => {
  const HOST_ROOT_ID = 'ag-margin-notes-root';

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderMarkdown(text) {
    if (window.__AG_MARGIN_MARKDOWN__?.render) {
      return window.__AG_MARGIN_MARKDOWN__.render(text);
    }
    return escapeHtml(text).replace(/\n/g, '<br>');
  }

  function detectHostTheme() {
    const bodyStyle = window.getComputedStyle(document.body);
    const bg = bodyStyle.backgroundColor || '';
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    let isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (match) {
      const r = Number(match[1]);
      const g = Number(match[2]);
      const b = Number(match[3]);
      const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      isDark = luminance < 0.5;
    }
    const fontFamily =
      bodyStyle.fontFamily ||
      "'Google Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    return { isDark, fontFamily };
  }

  function getDrawerStyles(fontFamily) {
    return `
      :host {
        --bg-surface: #131314;
        --bg-panel: #1b1c1d;
        --bg-card: #242628;
        --bg-card-hover: #2b2e31;
        --bg-input: #131314;
        --border-subtle: rgba(255, 255, 255, 0.10);
        --border-active: rgba(138, 180, 248, 0.55);
        --text-primary: #e3e3e3;
        --text-secondary: #9aa0a6;
        --text-muted: #757b82;
        --accent: #8ab4f8;
        --accent-bg: rgba(138, 180, 248, 0.14);
        --accent-text: #062e6f;
        --danger: #f28b82;
        --success: #81c995;
        --shadow-lg: 0 12px 32px rgba(0, 0, 0, 0.45);
        --shadow-sm: 0 4px 14px rgba(0, 0, 0, 0.35);
        font-family: ${fontFamily};
        color: var(--text-primary);
      }

      :host(.theme-light) {
        --bg-surface: #ffffff;
        --bg-panel: #f8f9fa;
        --bg-card: #ffffff;
        --bg-card-hover: #f1f3f4;
        --bg-input: #f8f9fa;
        --border-subtle: rgba(0, 0, 0, 0.09);
        --border-active: rgba(26, 115, 232, 0.45);
        --text-primary: #1f1f1f;
        --text-secondary: #5f6368;
        --text-muted: #80868b;
        --accent: #1a73e8;
        --accent-bg: rgba(26, 115, 232, 0.10);
        --accent-text: #ffffff;
        --danger: #d93025;
        --success: #188038;
        --shadow-lg: 0 10px 28px rgba(0, 0, 0, 0.12);
        --shadow-sm: 0 3px 10px rgba(0, 0, 0, 0.12);
      }

      * {
        box-sizing: border-box;
      }

      /* Floating Ask about it pill */
      .ask-pill {
        position: fixed;
        z-index: 2147483645;
        display: none;
        align-items: center;
        gap: 6px;
        padding: 6px 12px;
        border-radius: 999px;
        background: var(--bg-card);
        color: var(--text-primary);
        border: 1px solid var(--border-subtle);
        box-shadow: var(--shadow-sm);
        font-size: 12.5px;
        font-weight: 500;
        cursor: pointer;
        user-select: none;
        transition: transform 100ms ease, border-color 120ms ease, background 120ms ease;
      }

      .ask-pill:hover {
        border-color: var(--accent);
        background: var(--bg-card-hover);
        transform: translateY(-1px);
      }

      .ask-pill svg {
        width: 14px;
        height: 14px;
        color: var(--accent);
      }

      /* Collapsed edge toggle handle */
      .edge-toggle {
        position: fixed;
        right: 0;
        top: 50%;
        transform: translateY(-50%);
        z-index: 2147483640;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        padding: 10px 8px;
        background: var(--bg-panel);
        color: var(--text-primary);
        border: 1px solid var(--border-subtle);
        border-right: none;
        border-radius: 12px 0 0 12px;
        box-shadow: var(--shadow-sm);
        cursor: pointer;
        transition: background 140ms ease, padding-right 140ms ease;
      }

      .edge-toggle:hover {
        background: var(--bg-card-hover);
        padding-right: 11px;
      }

      .edge-toggle.hidden {
        display: none;
      }

      .edge-badge {
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        border-radius: 999px;
        background: var(--accent-bg);
        color: var(--accent);
        font-size: 11px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      /* Main collapsible right drawer — split pane docked right below the top bar */
      .drawer {
        position: fixed;
        top: var(--ag-top-offset, 44px);
        right: 0;
        bottom: 0;
        width: 380px;
        min-width: 280px;
        max-width: 70vw;
        z-index: 2147483642;
        background: var(--bg-panel);
        border-top: 1px solid var(--border-subtle);
        border-left: 1px solid var(--border-subtle);
        border-radius: 0;
        box-shadow: -2px 0 16px rgba(0, 0, 0, 0.16);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        transform: translateX(0);
        opacity: 1;
        transition: transform 180ms cubic-bezier(0.2, 0, 0, 1), opacity 160ms ease;
      }

      .drawer.resizing {
        transition: none;
        user-select: none;
      }

      .resize-handle {
        position: absolute;
        top: 0;
        left: 0;
        bottom: 0;
        width: 7px;
        cursor: ew-resize;
        z-index: 20;
      }

      .resize-handle::after {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        bottom: 0;
        width: 2px;
        background: transparent;
        transition: background 120ms ease;
      }

      .resize-handle:hover::after,
      .drawer.resizing .resize-handle::after {
        background: var(--accent);
      }

      .resize-ratio-badge {
        position: absolute;
        top: 50%;
        left: 14px;
        transform: translateY(-50%);
        z-index: 25;
        padding: 4px 9px;
        border-radius: 999px;
        background: var(--bg-surface);
        border: 1px solid var(--border-active);
        color: var(--text-primary);
        font-size: 11.5px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        box-shadow: var(--shadow-sm);
        pointer-events: none;
        display: none;
      }

      .drawer.resizing .resize-ratio-badge {
        display: inline-flex;
      }

      .drawer.collapsed {
        transform: translateX(100%);
        opacity: 0;
        pointer-events: none;
      }

      .drawer-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 14px;
        border-bottom: 1px solid var(--border-subtle);
        background: var(--bg-surface);
        gap: 8px;
      }

      .header-left {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }

      .header-title {
        font-size: 13.5px;
        font-weight: 600;
        letter-spacing: -0.01em;
        white-space: nowrap;
      }

      .count-pill {
        font-size: 11px;
        font-weight: 600;
        padding: 1px 7px;
        border-radius: 999px;
        background: var(--accent-bg);
        color: var(--accent);
      }

      .header-actions {
        display: flex;
        align-items: center;
        gap: 4px;
      }

      .icon-btn {
        height: 28px;
        padding: 0 8px;
        border-radius: 8px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--text-secondary);
        font-size: 11.5px;
        font-weight: 500;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
        transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
      }

      .icon-btn:hover {
        background: var(--bg-card-hover);
        color: var(--text-primary);
      }

      .icon-btn.active {
        border-color: var(--border-active);
        color: var(--accent);
        background: var(--accent-bg);
      }

      .status-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 7px 14px;
        font-size: 11.5px;
        color: var(--text-secondary);
        border-bottom: 1px solid var(--border-subtle);
        background: var(--bg-panel);
        gap: 8px;
      }

      .status-item {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex-shrink: 0;
        background: var(--text-muted);
      }

      .dot.ok {
        background: var(--success);
      }

      .dot.warn {
        background: #fbbc04;
      }

      .notes-list {
        flex: 1;
        overflow-y: auto;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .notes-list::-webkit-scrollbar {
        width: 6px;
      }

      .notes-list::-webkit-scrollbar-thumb {
        background: var(--border-subtle);
        border-radius: 3px;
      }

      .empty-state {
        margin: auto 0;
        padding: 28px 18px;
        text-align: center;
        color: var(--text-secondary);
        font-size: 12.5px;
        line-height: 1.6;
      }

      .empty-state strong {
        color: var(--text-primary);
      }

      /* Collapsed compact button-like note pill */
      .note-pill {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 11px;
        background: var(--bg-card);
        border: 1px solid var(--border-subtle);
        border-radius: 10px;
        color: var(--text-primary);
        cursor: pointer;
        text-align: left;
        font-family: inherit;
        transition: background 120ms ease, border-color 120ms ease;
      }

      .note-pill:hover {
        background: var(--bg-card-hover);
        border-color: var(--border-active);
      }

      .note-pill.active {
        border-color: var(--border-active);
      }

      .note-pill-left {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1;
      }

      .note-pill-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--accent);
        flex-shrink: 0;
      }

      .note-pill-dot.pending {
        background: #fbbc04;
        animation: ag-dot-blink 1.2s ease-in-out infinite;
      }

      @keyframes ag-dot-blink {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.35; }
      }

      .note-pill-text {
        font-size: 12.5px;
        font-weight: 500;
        color: var(--text-primary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .note-pill-meta {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
        color: var(--text-muted);
        font-size: 11px;
      }

      .note-pill-count {
        padding: 1px 6px;
        border-radius: 999px;
        background: var(--accent-bg);
        color: var(--accent);
        font-weight: 600;
      }

      /* Expanded Note Card */
      .note-card {
        background: var(--bg-card);
        border: 1px solid var(--border-subtle);
        border-radius: 12px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        transition: border-color 140ms ease, box-shadow 140ms ease;
      }

      .note-card.active {
        border-color: var(--border-active);
      }

      .note-quote-row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 6px;
      }

      .note-card-actions {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        flex-shrink: 0;
      }

      .note-quote {
        flex: 1;
        font-size: 12px;
        line-height: 1.45;
        color: var(--text-secondary);
        border-left: 2.5px solid var(--accent);
        padding-left: 8px;
        cursor: pointer;
        display: -webkit-box;
        -webkit-line-clamp: 3;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      .note-quote:hover {
        color: var(--text-primary);
      }

      .note-action-btn,
      .note-delete {
        background: transparent;
        border: 1px solid transparent;
        color: var(--text-secondary);
        cursor: pointer;
        min-width: 28px;
        height: 28px;
        padding: 0 6px;
        border-radius: 7px;
        font-size: 14px;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
      }

      .note-action-btn svg {
        width: 16px;
        height: 16px;
      }

      .note-action-btn:hover {
        color: var(--text-primary);
        background: var(--bg-card-hover);
        border-color: var(--border-subtle);
      }

      .note-delete:hover {
        color: var(--danger);
        background: rgba(242, 139, 130, 0.12);
      }

      .note-delete.confirming {
        color: #fff;
        background: var(--danger);
        border-color: var(--danger);
        padding: 0 8px;
        font-size: 11.5px;
        font-weight: 600;
        white-space: nowrap;
      }

      .note-messages {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .msg {
        font-size: 12.5px;
        line-height: 1.55;
        word-break: break-word;
      }

      .msg-user {
        color: var(--text-primary);
        font-weight: 500;
        padding: 6px 9px;
        border-radius: 8px;
        background: var(--accent-bg);
      }

      .msg-assistant {
        color: var(--text-primary);
        padding: 2px 2px;
      }

      .msg-error {
        color: var(--danger);
        font-size: 12px;
        padding: 6px 8px;
        border-radius: 8px;
        background: rgba(242, 139, 130, 0.10);
      }

      .msg-streaming {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 11.5px;
        color: var(--accent);
      }

      /* Full GFM Markdown typography inside assistant answers */
      .msg-assistant p {
        margin: 0 0 8px;
      }
      .msg-assistant p:last-child {
        margin-bottom: 0;
      }
      .msg-assistant strong,
      .msg-assistant b {
        font-weight: 650;
        color: var(--text-primary);
      }
      .msg-assistant em,
      .msg-assistant i {
        font-style: italic;
      }
      .msg-assistant del,
      .msg-assistant s {
        text-decoration: line-through;
        opacity: 0.72;
      }
      .msg-assistant h1,
      .msg-assistant h2,
      .msg-assistant h3,
      .msg-assistant h4,
      .msg-assistant h5,
      .msg-assistant h6 {
        margin: 10px 0 5px;
        font-weight: 600;
        color: var(--text-primary);
        line-height: 1.35;
      }
      .msg-assistant h1:first-child,
      .msg-assistant h2:first-child,
      .msg-assistant h3:first-child,
      .msg-assistant h4:first-child {
        margin-top: 0;
      }
      .msg-assistant h1 { font-size: 15px; }
      .msg-assistant h2 { font-size: 14px; }
      .msg-assistant h3 { font-size: 13px; }
      .msg-assistant h4,
      .msg-assistant h5,
      .msg-assistant h6 { font-size: 12.5px; }

      .msg-assistant ul,
      .msg-assistant ol {
        margin: 4px 0 8px;
        padding-left: 18px;
      }
      .msg-assistant li {
        margin: 3px 0;
      }
      .msg-assistant li > ul,
      .msg-assistant li > ol {
        margin: 2px 0 2px;
      }
      .msg-assistant input[type="checkbox"] {
        margin-right: 6px;
        accent-color: var(--accent);
      }
      .msg-assistant blockquote {
        margin: 6px 0;
        padding: 5px 10px;
        border-left: 2.5px solid var(--border-active);
        color: var(--text-secondary);
        background: rgba(138, 180, 248, 0.05);
        border-radius: 0 6px 6px 0;
      }
      .msg-assistant blockquote p:last-child {
        margin-bottom: 0;
      }
      .msg-assistant hr {
        border: none;
        border-top: 1px solid var(--border-subtle);
        margin: 10px 0;
      }
      .msg-assistant a,
      .msg-assistant .md-link {
        color: var(--accent);
        text-decoration: underline;
        text-underline-offset: 2px;
        cursor: pointer;
      }
      .msg-assistant a:hover {
        opacity: 0.85;
      }
      .msg-assistant .md-file-link {
        color: var(--accent);
        background: var(--accent-bg);
        padding: 1px 5px;
        border-radius: 4px;
        text-decoration: none;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 11.5px;
      }
      .msg-assistant img {
        max-width: 100%;
        border-radius: 8px;
        margin: 6px 0;
      }
      .msg-assistant .md-table-wrap {
        overflow-x: auto;
        margin: 8px 0;
      }
      .msg-assistant .md-table,
      .msg-assistant table {
        width: 100%;
        border-collapse: collapse;
        font-size: 11.5px;
      }
      .msg-assistant th,
      .msg-assistant td {
        border: 1px solid var(--border-subtle);
        padding: 5px 8px;
        text-align: left;
      }
      .msg-assistant th {
        background: var(--bg-input);
        font-weight: 600;
      }
      .code-wrap {
        margin: 8px 0;
        border-radius: 8px;
        overflow: hidden;
        border: 1px solid var(--border-subtle);
        background: var(--bg-input);
      }
      .code-lang {
        padding: 3px 10px;
        font-size: 10.5px;
        color: var(--text-muted);
        border-bottom: 1px solid var(--border-subtle);
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }
      .code-block {
        margin: 0;
        padding: 8px 10px;
        overflow-x: auto;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 11.5px;
        line-height: 1.45;
      }

      .msg-assistant :not(pre) > code,
      .inline-code {
        padding: 1px 5px;
        border-radius: 4px;
        background: var(--bg-input);
        border: 1px solid var(--border-subtle);
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 11.5px;
      }

      /* LaTeX MathML styling */
      .md-math-block {
        margin: 8px 0;
        padding: 8px 10px;
        overflow-x: auto;
        text-align: center;
        font-size: 1.08em;
        background: rgba(138, 180, 248, 0.04);
        border-radius: 8px;
      }

      .md-math-inline {
        font-size: 1.04em;
        vertical-align: baseline;
      }

      math {
        color: var(--text-primary);
      }

      .note-composer {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding-top: 4px;
        border-top: 1px solid var(--border-subtle);
      }

      .note-textarea {
        width: 100%;
        min-height: 54px;
        max-height: 140px;
        resize: vertical;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--border-subtle);
        background: var(--bg-input);
        color: var(--text-primary);
        font-family: inherit;
        font-size: 12.5px;
        line-height: 1.45;
        outline: none;
      }

      .note-textarea:focus {
        border-color: var(--accent);
      }

      .composer-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .hint-text {
        font-size: 11px;
        color: var(--text-muted);
      }

      .send-btn {
        padding: 5px 12px;
        border-radius: 999px;
        border: none;
        background: var(--accent);
        color: var(--accent-text);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: opacity 120ms ease;
      }

      .send-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }

      .toast {
        position: absolute;
        bottom: 14px;
        left: 14px;
        right: 14px;
        padding: 8px 12px;
        border-radius: 10px;
        background: var(--bg-surface);
        border: 1px solid var(--border-active);
        color: var(--text-primary);
        font-size: 12px;
        box-shadow: var(--shadow-sm);
        display: none;
      }

      .toast.show {
        display: block;
      }

      /* Integrated side-pane File Viewer for file:// links */
      .file-viewer {
        position: absolute;
        inset: 0;
        z-index: 30;
        background: var(--bg-panel);
        display: none;
        flex-direction: column;
      }

      .file-viewer.open {
        display: flex;
      }

      .file-viewer-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 12px;
        background: var(--bg-surface);
        border-bottom: 1px solid var(--border-subtle);
      }

      .file-viewer-title {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--text-primary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        flex: 1;
      }

      .file-viewer-body {
        flex: 1;
        overflow: auto;
        padding: 8px 0;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 11.5px;
        line-height: 1.5;
      }

      .fv-line {
        display: flex;
        padding: 0 12px 0 0;
      }

      .fv-line.hl {
        background: var(--accent-bg);
      }

      .fv-num {
        width: 42px;
        flex-shrink: 0;
        text-align: right;
        padding-right: 10px;
        color: var(--text-muted);
        user-select: none;
      }

      .fv-code {
        white-space: pre;
        color: var(--text-primary);
      }
    `;
  }

  class MarginDrawerUI {
    constructor(handlers) {
      this.handlers = handlers;
      this.isOpen = false;
      this.activeNoteId = null;
      this.notes = [];
      this.collapsedIds = new Set();
      this.confirmDeleteId = null;
      this.confirmDeleteTimer = null;
      this.hostStatus = { hostInstalled: false, hasAgy: false };
      this.folderStatus = { bound: false, granted: false, name: '' };
      this.toastTimer = null;

      this._mount();
    }

    _mount() {
      let host = document.getElementById(HOST_ROOT_ID);
      if (host) host.remove();

      host = document.createElement('div');
      host.id = HOST_ROOT_ID;
      document.body.appendChild(host);

      this.host = host;
      this.shadow = host.attachShadow({ mode: 'open' });

      const { isDark, fontFamily } = detectHostTheme();
      if (!isDark) {
        this.host.classList.add('theme-light');
      }

      this.shadow.innerHTML = `
        <style>${getDrawerStyles(fontFamily)}</style>

        <button class="ask-pill" id="ask-pill" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
          <span>Ask about it</span>
        </button>

        <button class="edge-toggle" id="edge-toggle" type="button" title="打开 Margin Notes 批注侧栏">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
          <span class="edge-badge" id="edge-badge">0</span>
        </button>

        <aside class="drawer collapsed" id="drawer">
          <div class="resize-handle" id="resize-handle" title="拖动调整分栏比例（双击恢复默认）"></div>
          <div class="resize-ratio-badge" id="resize-ratio-badge">35%</div>
          <header class="drawer-header">
            <div class="header-left">
              <span class="header-title">Margin Notes</span>
              <span class="count-pill" id="count-pill">0</span>
            </div>
            <div class="header-actions">
              <button class="icon-btn" id="btn-collapse-all" type="button" title="一键折叠或展开全部批注">
                <span>全折</span>
              </button>
              <button class="icon-btn" id="btn-folder" type="button" title="绑定本地项目文件夹同步 .json / .md">
                <span>目录</span>
              </button>
              <button class="icon-btn" id="btn-close" type="button" title="收起侧栏">✕</button>
            </div>
          </header>

          <div class="status-bar">
            <span class="status-item" id="bridge-status">
              <span class="dot"></span>
              <span>检测 Side Question...</span>
            </span>
            <span class="status-item" id="folder-status">浏览器本地存储</span>
          </div>

          <div class="notes-list" id="notes-list"></div>
          <div class="toast" id="toast"></div>
          <div class="file-viewer" id="file-viewer">
            <div class="file-viewer-header">
              <button class="icon-btn" id="fv-back" type="button">← 返回批注</button>
              <span class="file-viewer-title" id="fv-title"></span>
            </div>
            <div class="file-viewer-body" id="fv-body"></div>
          </div>
        </aside>
      `;

      this.$askPill = this.shadow.getElementById('ask-pill');
      this.$edgeToggle = this.shadow.getElementById('edge-toggle');
      this.$edgeBadge = this.shadow.getElementById('edge-badge');
      this.$drawer = this.shadow.getElementById('drawer');
      this.$resizeHandle = this.shadow.getElementById('resize-handle');
      this.$resizeBadge = this.shadow.getElementById('resize-ratio-badge');
      this.$countPill = this.shadow.getElementById('count-pill');
      this.$notesList = this.shadow.getElementById('notes-list');
      this.$bridgeStatus = this.shadow.getElementById('bridge-status');
      this.$folderStatus = this.shadow.getElementById('folder-status');
      this.$btnCollapseAll = this.shadow.getElementById('btn-collapse-all');
      this.$btnFolder = this.shadow.getElementById('btn-folder');
      this.$btnClose = this.shadow.getElementById('btn-close');
      this.$toast = this.shadow.getElementById('toast');
      this.$fileViewer = this.shadow.getElementById('file-viewer');
      this.$fvBack = this.shadow.getElementById('fv-back');
      this.$fvTitle = this.shadow.getElementById('fv-title');
      this.$fvBody = this.shadow.getElementById('fv-body');

      this.$askPill.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      this.$askPill.addEventListener('click', (e) => {
        e.stopPropagation();
        this.hideAskPill();
        this.handlers.onAskAboutSelection?.();
      });

      this.$edgeToggle.addEventListener('click', () => this.open());
      this.$btnClose.addEventListener('click', () => this.close());
      this.$btnCollapseAll.addEventListener('click', () => this.toggleAllCollapsed());
      this.$btnFolder.addEventListener('click', () => this.handlers.onBindFolder?.());
      this.$fvBack.addEventListener('click', () => this.hideFilePreview());

      this._initResize();
      this.syncTheme();
    }

    showFilePreview({ fileName, filePath, content, truncated, startLine, endLine }) {
      this.$fvTitle.textContent = fileName || filePath || '文件预览';
      this.$fvTitle.title = filePath || '';
      const lines = String(content || '').split('\n');
      this.$fvBody.innerHTML = lines
        .map((line, idx) => {
          const num = idx + 1;
          const isHl = startLine && num >= startLine && num <= (endLine || startLine);
          return `<div class="fv-line ${isHl ? 'hl' : ''}" data-line="${num}"><span class="fv-num">${num}</span><span class="fv-code">${escapeHtml(
            line
          )}</span></div>`;
        })
        .join('') + (truncated ? '<div class="fv-line"><span class="fv-num">...</span><span class="fv-code">（文件较大，仅预览前 200KB）</span></div>' : '');
      this.$fileViewer.classList.add('open');
      if (startLine) {
        const targetEl = this.$fvBody.querySelector(`.fv-line[data-line="${startLine}"]`);
        if (targetEl) {
          setTimeout(() => targetEl.scrollIntoView({ block: 'center' }), 30);
        }
      }
    }

    hideFilePreview() {
      this.$fileViewer.classList.remove('open');
    }

    _computeDrawerWidth(ratio = this.drawerRatio) {
      const vw = Math.max(400, window.innerWidth);
      const minW = 280;
      const maxW = Math.max(360, Math.floor(vw * 0.70));
      const raw = Math.round(vw * ratio);
      return Math.min(maxW, Math.max(minW, raw));
    }

    _applyDrawerWidth(widthPx) {
      const w = Math.round(widthPx);
      this.$drawer.style.width = `${w}px`;
      document.documentElement.style.setProperty('--ag-mn-drawer-width', `${w}px`);
      if (this.$resizeBadge) {
        const pct = Math.round((w / Math.max(1, window.innerWidth)) * 100);
        this.$resizeBadge.textContent = `${100 - pct}% / ${pct}%`;
      }
    }

    _initResize() {
      const RATIO_KEY = 'ag_mn_drawer_ratio';
      const DEFAULT_RATIO = 0.34;
      this.drawerRatio = DEFAULT_RATIO;

      // Restore saved split ratio
      try {
        chrome.storage.local.get(RATIO_KEY).then((res) => {
          const saved = Number(res?.[RATIO_KEY]);
          if (saved >= 0.20 && saved <= 0.70) {
            this.drawerRatio = saved;
            this._applyDrawerWidth(this._computeDrawerWidth(this.drawerRatio));
          }
        });
      } catch {
        // ignore
      }

      this._applyDrawerWidth(this._computeDrawerWidth(this.drawerRatio));

      // Keep split ratio consistent when browser window resizes
      window.addEventListener('resize', () => {
        if (this.isOpen) {
          this._applyDrawerWidth(this._computeDrawerWidth(this.drawerRatio));
        }
      });

      this.$resizeHandle.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.drawerRatio = DEFAULT_RATIO;
        this._applyDrawerWidth(this._computeDrawerWidth(DEFAULT_RATIO));
        try {
          chrome.storage.local.set({ [RATIO_KEY]: DEFAULT_RATIO });
        } catch {
          // ignore
        }
      });

      this.$resizeHandle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();

        this.$drawer.classList.add('resizing');
        document.documentElement.classList.add('ag-mn-resizing');
        const prevCursor = document.body.style.cursor;
        const prevSelect = document.body.style.userSelect;
        document.body.style.cursor = 'ew-resize';
        document.body.style.userSelect = 'none';

        let currentWidth = this.$drawer.getBoundingClientRect().width;

        const onMove = (ev) => {
          const vw = Math.max(400, window.innerWidth);
          const maxW = Math.max(360, Math.floor(vw * 0.70));
          currentWidth = Math.min(maxW, Math.max(280, Math.round(vw - ev.clientX)));
          this.drawerRatio = currentWidth / vw;
          this._applyDrawerWidth(currentWidth);
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onUp, true);
          this.$drawer.classList.remove('resizing');
          document.documentElement.classList.remove('ag-mn-resizing');
          document.body.style.cursor = prevCursor;
          document.body.style.userSelect = prevSelect;
          try {
            chrome.storage.local.set({ [RATIO_KEY]: Number(this.drawerRatio.toFixed(4)) });
          } catch {
            // ignore
          }
        };

        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
      });
    }

    expandNote(noteId) {
      if (noteId) this.collapsedIds.delete(noteId);
    }

    collapseNote(noteId) {
      if (noteId) this.collapsedIds.add(noteId);
    }

    collapseNotes(noteIds) {
      for (const id of noteIds || []) {
        this.collapsedIds.add(id);
      }
    }

    toggleAllCollapsed() {
      if (this.notes.length === 0) return;
      const allCollapsed = this.notes.every((n) => this.collapsedIds.has(n.id));
      if (allCollapsed) {
        this.collapsedIds.clear();
      } else {
        this.notes.forEach((n) => this.collapsedIds.add(n.id));
      }
      this.renderNotes(this.notes, this.activeNoteId, false);
    }

    syncTheme() {
      const { isDark } = detectHostTheme();
      this.host.classList.toggle('theme-light', !isDark);

      // Measure native titlebar bottom so the drawer docks seamlessly right below it
      const titlebarBtn =
        document.querySelector('[data-testid="toggle-aux-sidebar"]') ||
        document.querySelector('[data-testid="toggle-overview-panel"]') ||
        document.querySelector('[data-testid="titlebar-more-actions"]');
      if (titlebarBtn) {
        const b = titlebarBtn.getBoundingClientRect().bottom;
        if (b > 20 && b < 100) {
          this.host.style.setProperty('--ag-top-offset', `${Math.round(b + 6)}px`);
        }
      }
    }

    showAskPill(rect) {
      const pillWidth = 124;
      const pillHeight = 32;
      const topOffset = parseInt(this.host.style.getPropertyValue('--ag-top-offset') || '48', 10);
      // Prefer placing just above the selection; if too close to titlebar, place just below it
      let top = rect.top - pillHeight - 8;
      if (top < topOffset + 4) {
        top = Math.min(window.innerHeight - pillHeight - 12, rect.bottom + 8);
      }
      const left = Math.min(
        window.innerWidth - pillWidth - 12,
        Math.max(12, rect.left + rect.width / 2 - pillWidth / 2)
      );
      this.$askPill.style.top = `${Math.round(top)}px`;
      this.$askPill.style.left = `${Math.round(left)}px`;
      this.$askPill.style.display = 'inline-flex';
    }

    hideAskPill() {
      this.$askPill.style.display = 'none';
    }

    open() {
      this.isOpen = true;
      this.syncTheme();
      this._applyDrawerWidth(this._computeDrawerWidth(this.drawerRatio));
      document.documentElement.classList.add('ag-mn-split-open');
      this.$drawer.classList.remove('collapsed');
      this.$edgeToggle.classList.add('hidden');
    }

    close() {
      this.isOpen = false;
      document.documentElement.classList.remove('ag-mn-split-open', 'ag-mn-resizing');
      this.$drawer.classList.add('collapsed');
      this.$edgeToggle.classList.remove('hidden');
    }

    toggle() {
      if (this.isOpen) this.close();
      else this.open();
    }

    showToast(message, duration = 3000) {
      this.$toast.textContent = message;
      this.$toast.classList.add('show');
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => {
        this.$toast.classList.remove('show');
      }, duration);
    }

    setStatus({ hostStatus, folderStatus }) {
      if (hostStatus) this.hostStatus = hostStatus;
      if (folderStatus) this.folderStatus = folderStatus;

      const hs = this.hostStatus || {};
      let dotClass = 'warn';
      let label = '待注册本地桥接（点扩展图标查看）';
      if (hs.hostInstalled && hs.hasAgy) {
        dotClass = 'ok';
        label = '已就绪（本地 agy 自动代理）';
      } else if (hs.hostInstalled && !hs.hasAgy) {
        dotClass = 'warn';
        label = '未检测到 agy CLI';
      }

      this.$bridgeStatus.innerHTML = `<span class="dot ${dotClass}"></span><span>${escapeHtml(
        label
      )}</span>`;

      if (this.folderStatus.bound) {
        this.$folderStatus.textContent = `目录: ${this.folderStatus.name}`;
        this.$btnFolder.classList.add('active');
      } else {
        this.$folderStatus.textContent = '浏览器本地存储';
        this.$btnFolder.classList.remove('active');
      }
    }

    renderNotes(notes, activeNoteId = this.activeNoteId, focusComposer = false) {
      this.notes = notes;
      this.activeNoteId = activeNoteId;
      this.$countPill.textContent = String(notes.length);
      this.$edgeBadge.textContent = String(notes.length);

      const allCollapsed = notes.length > 0 && notes.every((n) => this.collapsedIds.has(n.id));
      if (this.$btnCollapseAll) {
        this.$btnCollapseAll.style.display = notes.length > 0 ? 'inline-flex' : 'none';
        this.$btnCollapseAll.innerHTML = `<span>${allCollapsed ? '全展' : '全折'}</span>`;
      }

      if (notes.length === 0) {
        this.$notesList.innerHTML = `
          <div class="empty-state">
            在左侧长回答中选中任意文字，<br>
            点击 <strong>Ask about it</strong> 即可在此创建锚定批注。<br><br>
            完全不改动原生界面，通过本地 <strong>agy CLI</strong> 自动携带完整主对话上下文回答。
          </div>
        `;
        return;
      }

      this.$notesList.innerHTML = notes
        .map((note) => {
          const isActive = note.id === this.activeNoteId;
          const isCollapsed = this.collapsedIds.has(note.id);
          const msgCount = (note.messages || []).filter((m) => m.role === 'user').length;

          // Compact button-like row when collapsed
          if (isCollapsed) {
            const firstQuestion = (note.messages || []).find((m) => m.role === 'user')?.text;
            const preview = firstQuestion || note.quote.exact;
            return `
              <button
                type="button"
                class="note-pill ${isActive ? 'active' : ''}"
                data-note-id="${escapeHtml(note.id)}"
                data-action="expand"
                title="${escapeHtml(note.quote.exact)}"
              >
                <span class="note-pill-left">
                  <span class="note-pill-dot ${note.isPending ? 'pending' : ''}"></span>
                  <span class="note-pill-text">${escapeHtml(preview)}</span>
                </span>
                <span class="note-pill-meta">
                  ${msgCount > 0 ? `<span class="note-pill-count">${msgCount}</span>` : ''}
                  <span>▸</span>
                </span>
              </button>
            `;
          }

          const msgsHtml = (note.messages || [])
            .map((msg) => {
              if (msg.role === 'user') {
                return `<div class="msg msg-user">${escapeHtml(msg.text)}</div>`;
              }
              if (msg.role === 'error') {
                return `<div class="msg msg-error">${escapeHtml(msg.text)}</div>`;
              }
              return `<div class="msg msg-assistant">${renderMarkdown(msg.text)}</div>`;
            })
            .join('');

          const streamingHtml = note.isPending
            ? note.streamingText
              ? `<div class="msg msg-assistant">${renderMarkdown(note.streamingText)}</div><div class="msg-streaming">● 正在流式生成...</div>`
              : `<div class="msg-streaming">● 正在通过本地 agy 生成回答（可放心切换对话）...</div>`
            : '';

          return `
            <article class="note-card ${isActive ? 'active' : ''}" data-note-id="${escapeHtml(
            note.id
          )}">
              <div class="note-quote-row">
                <div class="note-quote" data-action="locate" title="点击定位到正文高亮处">
                  ${escapeHtml(note.quote.exact)}
                </div>
                <div class="note-card-actions">
                  <button class="note-action-btn" data-action="collapse" title="收起为紧凑按钮">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="18 15 12 9 6 15"></polyline>
                    </svg>
                  </button>
                  <button
                    class="note-delete ${this.confirmDeleteId === note.id ? 'confirming' : ''}"
                    data-action="delete"
                    title="${this.confirmDeleteId === note.id ? '再次点击确认永久删除本地记录' : '删除此批注'}"
                  >${this.confirmDeleteId === note.id ? '确认删除?' : '✕'}</button>
                </div>
              </div>
              <div class="note-messages">
                ${msgsHtml}
                ${streamingHtml}
              </div>
              ${
                isActive
                  ? `
                <div class="note-composer">
                  <textarea
                    class="note-textarea"
                    data-action="input"
                    placeholder="针对这段高亮提问… (Enter 发送，Shift+Enter 换行)"
                    ${note.isPending ? 'disabled' : ''}
                  ></textarea>
                  <div class="composer-footer">
                    <span class="hint-text">本地 agy · 带完整主对话上下文</span>
                    <button class="send-btn" data-action="send" ${
                      note.isPending ? 'disabled' : ''
                    }>发送</button>
                  </div>
                </div>
              `
                  : ''
              }
            </article>
          `;
        })
        .join('');

      this._bindNoteEvents(focusComposer);
    }

    _bindNoteEvents(focusComposer) {
      // Collapsed pill buttons -> expand & locate
      this.$notesList.querySelectorAll('.note-pill').forEach((pill) => {
        const noteId = pill.dataset.noteId;
        pill.addEventListener('click', (e) => {
          e.stopPropagation();
          this.expandNote(noteId);
          this.handlers.onSelectNote?.(noteId, true);
        });
      });

      // Expanded note cards
      this.$notesList.querySelectorAll('.note-card').forEach((card) => {
        const noteId = card.dataset.noteId;

        card.addEventListener('click', (e) => {
          const link = e.target?.closest?.('a[href]');
          if (link) {
            e.preventDefault();
            e.stopPropagation();
            const href = link.getAttribute('href');
            if (href) this.handlers.onOpenLink?.(href);
            return;
          }

          const action = e.target?.closest?.('[data-action]')?.dataset?.action;
          if (action === 'collapse') {
            e.stopPropagation();
            this.collapseNote(noteId);
            this.renderNotes(this.notes, this.activeNoteId, false);
            return;
          }
          if (action === 'delete') {
            e.stopPropagation();
            if (this.confirmDeleteId === noteId) {
              this.confirmDeleteId = null;
              clearTimeout(this.confirmDeleteTimer);
              this.collapsedIds.delete(noteId);
              this.handlers.onDeleteNote?.(noteId);
            } else {
              this.confirmDeleteId = noteId;
              clearTimeout(this.confirmDeleteTimer);
              this.confirmDeleteTimer = setTimeout(() => {
                if (this.confirmDeleteId === noteId) {
                  this.confirmDeleteId = null;
                  this.renderNotes(this.notes, this.activeNoteId, false);
                }
              }, 3500);
              this.renderNotes(this.notes, this.activeNoteId, false);
            }
            return;
          }
          if (this.confirmDeleteId) {
            this.confirmDeleteId = null;
            clearTimeout(this.confirmDeleteTimer);
          }
          if (action === 'locate') {
            e.stopPropagation();
            this.handlers.onSelectNote?.(noteId, true);
            return;
          }
          if (noteId !== this.activeNoteId) {
            this.handlers.onSelectNote?.(noteId, false);
          }
        });

        const textarea = card.querySelector('.note-textarea');
        const sendBtn = card.querySelector('.send-btn');

        const submit = () => {
          if (!textarea) return;
          const q = textarea.value.trim();
          if (!q) return;
          textarea.value = '';
          this.handlers.onSubmitQuestion?.(noteId, q);
        };

        if (textarea) {
          textarea.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          });
          if (focusComposer && noteId === this.activeNoteId) {
            setTimeout(() => textarea.focus(), 40);
          }
        }

        if (sendBtn) {
          sendBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            submit();
          });
        }
      });

      if (this.activeNoteId) {
        const activeCard = this.$notesList.querySelector(
          `.note-card[data-note-id="${CSS.escape(this.activeNoteId)}"]`
        );
        if (activeCard) {
          activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }
  }

  window.__AG_MARGIN_DRAWER_UI__ = MarginDrawerUI;
})();
