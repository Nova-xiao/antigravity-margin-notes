/**
 * Lightweight, XSS-safe Markdown + LaTeX Math renderer for Antigravity Margin Notes.
 * Uses bundled KaTeX with native MathML output (`output: 'mathml'`) for crisp vector math
 * inside Shadow DOM without external fonts or CDN dependencies.
 */
(() => {
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderMath(expr, displayMode) {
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

  function renderInline(text) {
    const slots = [];
    const stash = (html) => {
      const idx = slots.length;
      slots.push(html);
      return `\u0000SLOT${idx}\u0000`;
    };

    // 1. Protect inline code spans first so $ inside code is never parsed as math
    let out = String(text || '').replace(/`([^`\n]+)`/g, (_, code) => {
      return stash(`<code class="inline-code">${escapeHtml(code)}</code>`);
    });

    // 2. Display math inside a line: $$...$$ and \[...\]
    out = out.replace(/\$\$([^$\n]+?)\$\$/g, (_, expr) => stash(renderMath(expr, true)));
    out = out.replace(/\\\[([\s\S]+?)\\\]/g, (_, expr) => stash(renderMath(expr, true)));

    // 3. Inline math: \(...\) and $...$ (avoid matching currency like "$100 and $200")
    out = out.replace(/\\\((.+?)\\\)/g, (_, expr) => stash(renderMath(expr, false)));
    out = out.replace(/(^|[^\\$])\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\d)/g, (full, pre, expr) => {
      // Skip plain numbers like $50$ if ever written, keep real math
      if (/^\d+(?:[.,]\d+)?$/.test(expr)) return full;
      return pre + stash(renderMath(expr, false));
    });

    // 4. Escape remaining HTML
    out = escapeHtml(out);

    // 5. Links: [label](https://...)
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
      return `<a class="md-link" href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    });

    // 6. Bold / Italic / Strikethrough
    out = out.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

    // 7. Restore stashed code & math HTML
    out = out.replace(/\u0000SLOT(\d+)\u0000/g, (_, idx) => slots[Number(idx)] || '');
    return out;
  }

  function parseTable(lines, startIdx) {
    const headerLine = lines[startIdx];
    const sepLine = lines[startIdx + 1];
    if (!sepLine || !/^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(sepLine)) {
      return null;
    }

    const splitRow = (row) =>
      row
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());

    const headers = splitRow(headerLine);
    const bodyRows = [];
    let i = startIdx + 2;
    while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
      bodyRows.push(splitRow(lines[i]));
      i++;
    }

    const thHtml = headers.map((h) => `<th>${renderInline(h)}</th>`).join('');
    const tbHtml = bodyRows
      .map(
        (r) =>
          `<tr>${headers.map((_, idx) => `<td>${renderInline(r[idx] || '')}</td>`).join('')}</tr>`
      )
      .join('');

    return {
      html: `<div class="md-table-wrap"><table class="md-table"><thead><tr>${thHtml}</tr></thead><tbody>${tbHtml}</tbody></table></div>`,
      nextIdx: i,
    };
  }

  function renderMarkdown(rawText) {
    const src = String(rawText || '').replace(/\r\n/g, '\n');
    const lines = src.split('\n');
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Fenced code block
      const fenceMatch = line.match(/^\s*```([\w.+-]*)\s*$/);
      if (fenceMatch) {
        const lang = fenceMatch[1] || '';
        const codeLines = [];
        i++;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        const langBadge = lang ? `<div class="code-lang">${escapeHtml(lang)}</div>` : '';
        blocks.push(
          `<div class="code-wrap">${langBadge}<pre class="code-block"><code>${escapeHtml(
            codeLines.join('\n')
          )}</code></pre></div>`
        );
        continue;
      }

      // Multi-line display math block: $$ ... $$ or \[ ... \]
      if (trimmed === '$$' || trimmed === '\\[') {
        const closing = trimmed === '$$' ? '$$' : '\\]';
        const mathLines = [];
        i++;
        while (i < lines.length && lines[i].trim() !== closing) {
          mathLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        blocks.push(renderMath(mathLines.join('\n'), true));
        continue;
      }

      // Single-line display math: $$ ... $$
      if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
        blocks.push(renderMath(trimmed.slice(2, -2), true));
        i++;
        continue;
      }

      // Single-line display math: \[ ... \]
      if (trimmed.startsWith('\\[') && trimmed.endsWith('\\]') && trimmed.length > 4) {
        blocks.push(renderMath(trimmed.slice(2, -2), true));
        i++;
        continue;
      }

      // Horizontal rule
      if (/^(\s*[-*_]\s*){3,}$/.test(line)) {
        blocks.push('<hr class="md-hr" />');
        i++;
        continue;
      }

      // Heading
      const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        blocks.push(`<h${level} class="md-h md-h${level}">${renderInline(headingMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      // Table
      if (line.includes('|') && i + 1 < lines.length) {
        const tbl = parseTable(lines, i);
        if (tbl) {
          blocks.push(tbl.html);
          i = tbl.nextIdx;
          continue;
        }
      }

      // Blockquote
      if (/^\s*>\s?/.test(line)) {
        const qLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          qLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        blocks.push(
          `<blockquote class="md-quote">${renderInline(qLines.join('\n')).replace(
            /\n/g,
            '<br>'
          )}</blockquote>`
        );
        continue;
      }

      // Unordered list
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(`<li>${renderInline(lines[i].replace(/^\s*[-*+]\s+/, ''))}</li>`);
          i++;
        }
        blocks.push(`<ul class="md-list md-ul">${items.join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+[.)]\s+/, ''))}</li>`);
          i++;
        }
        blocks.push(`<ol class="md-list md-ol">${items.join('')}</ol>`);
        continue;
      }

      // Paragraph
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        lines[i].trim() !== '$$' &&
        lines[i].trim() !== '\\[' &&
        !/^\s*```/.test(lines[i]) &&
        !/^(#{1,4})\s+/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i]) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i]) &&
        !/^(\s*[-*_]\s*){3,}$/.test(lines[i])
      ) {
        pLines.push(lines[i]);
        i++;
      }
      blocks.push(`<p class="md-p">${renderInline(pLines.join('\n')).replace(/\n/g, '<br>')}</p>`);
    }

    return blocks.join('');
  }

  window.__AG_MARGIN_MARKDOWN__ = { render: renderMarkdown, escapeHtml };
})();
