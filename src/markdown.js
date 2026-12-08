/**
 * Lightweight, zero-dependency, XSS-safe Markdown renderer for Antigravity Margin Notes.
 * Supports headings, paragraphs, fenced code blocks, tables, lists, blockquotes,
 * horizontal rules, inline code, bold, italic, strikethrough, and safe links.
 */
(() => {
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderInline(text) {
    // Protect inline code spans first so markdown syntax inside code isn't parsed
    const codeSlots = [];
    let out = escapeHtml(text).replace(/`([^`\n]+)`/g, (_, code) => {
      const idx = codeSlots.length;
      codeSlots.push(`<code class="inline-code">${code}</code>`);
      return `\u0000CODE${idx}\u0000`;
    });

    // Links: [label](https://...)
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
      return `<a class="md-link" href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    });

    // Bold + italic
    out = out.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    // Bold
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    // Strikethrough
    out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    // Italic
    out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

    // Restore inline code
    out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSlots[Number(idx)] || '');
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

      // Blank line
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
        if (i < lines.length) i++; // skip closing fence
        const langBadge = lang ? `<div class="code-lang">${escapeHtml(lang)}</div>` : '';
        blocks.push(
          `<div class="code-wrap">${langBadge}<pre class="code-block"><code>${escapeHtml(
            codeLines.join('\n')
          )}</code></pre></div>`
        );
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
        blocks.push(`<blockquote class="md-quote">${renderInline(qLines.join('\n')).replace(/\n/g, '<br>')}</blockquote>`);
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

      // Paragraph (accumulate consecutive plain lines)
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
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
