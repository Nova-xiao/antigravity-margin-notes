/**
 * Full GitHub-Flavored Markdown (GFM) + LaTeX Math renderer for Antigravity Margin Notes.
 * Powered by bundled `marked` (GFM) + `katex` (native MathML output) with XSS sanitization.
 */
(() => {
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderMathHtml(expr, displayMode) {
    const trimmed = String(expr || '').trim();
    if (!trimmed) return '';
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try {
        const html = window.katex.renderToString(trimmed, {
          displayMode: Boolean(displayMode),
          output: 'mathml',
          throwOnError: false,
          strict: false,
        });
        return displayMode
          ? `<div class="md-math-block">${html}</div>`
          : `<span class="md-math-inline">${html}</span>`;
      } catch {
        // fallback below
      }
    }
    return displayMode
      ? `<pre class="code-block"><code>${escapeHtml(trimmed)}</code></pre>`
      : `<code class="inline-code">${escapeHtml(trimmed)}</code>`;
  }

  /**
   * Protects fenced/inline code, extracts LaTeX math into KaTeX MathML placeholders,
   * then restores code verbatim so `marked` parses all Markdown cleanly.
   */
  function extractMath(src) {
    const mathSlots = [];
    const codeSlots = [];

    const stashMath = (expr, displayMode) => {
      const idx = mathSlots.length;
      mathSlots.push(renderMathHtml(expr, displayMode));
      return `@@AGMATH_${idx}@@`;
    };

    const stashCode = (raw) => {
      const idx = codeSlots.length;
      codeSlots.push(raw);
      return `@@AGCODE_${idx}@@`;
    };

    // 1. Temporarily stash fenced code blocks (``` or ~~~)
    let out = src.replace(/(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g, (m) =>
      stashCode(m)
    );

    // 2. Temporarily stash inline code spans
    out = out.replace(/(`+)([^\n`]|`(?!`))+?\1/g, (m) => stashCode(m));

    // 3. Display math: $$...$$ and \[...\]
    out = out.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => `\n\n${stashMath(expr, true)}\n\n`);
    out = out.replace(/\\\[([\s\S]+?)\\\]/g, (_, expr) => `\n\n${stashMath(expr, true)}\n\n`);

    // 4. Inline math: \(...\) and $...$
    out = out.replace(/\\\((.+?)\\\)/g, (_, expr) => stashMath(expr, false));
    out = out.replace(/(^|[^\\$])\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\d)/g, (full, pre, expr) => {
      if (/^\d+(?:[.,]\d+)?$/.test(expr)) return full;
      return pre + stashMath(expr, false);
    });

    // 5. Restore code spans/blocks so `marked` renders them properly
    out = out.replace(/@@AGCODE_(\d+)@@/g, (_, idx) => codeSlots[Number(idx)] || '');

    return { text: out, mathSlots };
  }

  function sanitizeHtml(html) {
    return html
      .replace(/<(script|iframe|object|embed|style|form)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<(script|iframe|object|embed|style|link|meta)\b[^>]*\/?>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }

  function isSafeHref(href) {
    const h = String(href || '').trim();
    return /^(https?:\/\/|mailto:|file:\/\/|#)/i.test(h);
  }

  function buildMarkedInstance() {
    const MarkedLib = window.marked;
    if (!MarkedLib) return null;

    const renderer = new MarkedLib.Renderer();

    renderer.link = function ({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const rawHref = String(href || '').trim();
      if (!isSafeHref(rawHref)) {
        return text;
      }
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : ` title="${escapeHtml(rawHref)}"`;
      if (/^file:\/\//i.test(rawHref)) {
        return `<a class="md-file-link" href="${escapeHtml(rawHref)}" target="_blank" rel="noopener noreferrer"${titleAttr}>${text}</a>`;
      }
      return `<a class="md-link" href="${escapeHtml(rawHref)}" target="_blank" rel="noopener noreferrer"${titleAttr}>${text}</a>`;
    };

    renderer.code = function ({ text, lang }) {
      const cleanLang = (lang || '').trim().split(/\s+/)[0] || '';
      const langBadge = cleanLang ? `<div class="code-lang">${escapeHtml(cleanLang)}</div>` : '';
      return `<div class="code-wrap">${langBadge}<pre class="code-block"><code>${escapeHtml(
        text
      )}</code></pre></div>`;
    };

    renderer.table = function (token) {
      const headerCells = token.header
        .map((cell, idx) => {
          const align = token.align[idx] ? ` style="text-align:${token.align[idx]}"` : '';
          return `<th${align}>${this.parser.parseInline(cell.tokens)}</th>`;
        })
        .join('');
      const bodyRows = token.rows
        .map((row) => {
          const cells = row
            .map((cell, idx) => {
              const align = token.align[idx] ? ` style="text-align:${token.align[idx]}"` : '';
              return `<td${align}>${this.parser.parseInline(cell.tokens)}</td>`;
            })
            .join('');
          return `<tr>${cells}</tr>`;
        })
        .join('');
      return `<div class="md-table-wrap"><table class="md-table"><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>`;
    };

    return { MarkedLib, renderer };
  }

  /**
   * Fixes CommonMark's well-known CJK punctuation flanking issue where
   * `**“强调”**`, `**（重点）**`, or `**强调：**后面` fail to parse as <strong>.
   * Only touches text outside <pre>, <code>, and <math> tags.
   */
  function fixCjkEmphasis(html) {
    const protectedSlots = [];
    const stash = (m) => {
      const idx = protectedSlots.length;
      protectedSlots.push(m);
      return `@@AGPROT_${idx}@@`;
    };

    let out = html
      .replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, stash)
      .replace(/<code\b[^>]*>[\s\S]*?<\/code>/gi, stash)
      .replace(/<math\b[^>]*>[\s\S]*?<\/math>/gi, stash);

    // Replace remaining literal ***...***, **...**, and ~~...~~ in prose
    out = out.replace(/\*\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*\*/g, '<strong><em>$1</em></strong>');
    out = out.replace(/\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/~~([^\s~](?:[^~\n]*?[^\s~])?)~~/g, '<del>$1</del>');

    return out.replace(/@@AGPROT_(\d+)@@/g, (_, idx) => protectedSlots[Number(idx)] || '');
  }

  let cachedMarked = null;

  function renderMarkdown(rawText) {
    const src = String(rawText || '').replace(/\r\n/g, '\n');
    const { text, mathSlots } = extractMath(src);

    if (!cachedMarked) {
      cachedMarked = buildMarkedInstance();
    }

    let html;
    if (cachedMarked) {
      const { MarkedLib, renderer } = cachedMarked;
      html = MarkedLib.parse(text, {
        gfm: true,
        breaks: true,
        renderer,
      });
      html = sanitizeHtml(html);
      html = fixCjkEmphasis(html);
    } else {
      html = escapeHtml(text).replace(/\n/g, '<br>');
    }

    // Restore KaTeX MathML slots (unwrap <p> if display math is the sole child)
    html = html.replace(/<p>\s*@@AGMATH_(\d+)@@\s*<\/p>/g, (_, idx) => mathSlots[Number(idx)] || '');
    html = html.replace(/@@AGMATH_(\d+)@@/g, (_, idx) => mathSlots[Number(idx)] || '');

    return html;
  }

  window.__AG_MARGIN_MARKDOWN__ = { render: renderMarkdown, escapeHtml };
})();
