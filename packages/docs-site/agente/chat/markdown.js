// The model's answer as HTML, for the chat's bubbles and a run's output (plugins/run-button.js). Only the
// Markdown an answer uses: paragraphs, headings, lists, tables, code blocks, diffs, inline code, bold, italics,
// quotes and links. Everything is escaped first, so a page
// the model quoted can't put HTML or scripts on the site; a link opens only a page of this site (#/…) or
// an https address.
// chat/view.js calls this for each answer. Ported from pstack-skills (docs/theme/chat/markdown.js, #20).

const escape = (text) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// A link the chat may draw: a page of this site, or a page on the web over https.
const safeHref = (href) => (/^#\/[\w\-./?=#]*$/.test(href) || /^https:\/\/[^\s"<>]+$/.test(href) ? href : null);

function inline(text) {
  const codes = [];
  let out = escape(text).replace(/`([^`]+)`/g, (_, code) => `\u0000${codes.push(code) - 1}\u0000`);
  out = out
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (whole, label, href) => {
      const safe = safeHref(href.replace(/&amp;/g, '&'));
      if (!safe) return label;
      const outside = safe.startsWith('https:') ? ' target="_blank" rel="noopener"' : '';
      return `<a href="${escape(safe)}"${outside}>${label}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

const FENCE = /^\s*(`{3,})\s*([\w-]*)/;
const ITEM = /^\s*([-*]|\d+\.)\s+/;
const isRule = (line) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line ?? '') && line.includes('|');

/** The cells of a table's row. A bar inside inline code, or after a backslash, is part of its cell. */
const cells = (row) => (row.trim().replace(/^\||\|$/g, '').match(/(?:`[^`]*`|\\.|[^|])+/g) ?? []).map((cell) => inline(cell.trim().replace(/\\\|/g, '|')));

const MARK = { '+': 'md-add', '-': 'md-del', '@': 'md-at' };
function codeBlock(lines, language) {
  if (language !== 'diff') return `<pre><code>${escape(lines.join('\n'))}</code></pre>`;
  return `<pre class="md-diff"><code>${lines.map((line) => {
    const mark = /^(\+\+\+|---) /.test(line) ? 'md-file' : MARK[line[0]];
    return mark ? `<span class="${mark}">${escape(line)}</span>` : escape(line);
  }).join('\n')}</code></pre>`;
}

/** @param {string} markdown */
export function renderMarkdown(markdown) {
  const blocks = [];
  const lines = (markdown || '').replace(/\r/g, '').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(FENCE);
    if (fence) {
      // Only a line of as many backticks closes it, so a block can show another block.
      const closes = (text) => /^\s*`+\s*$/.test(text) && text.trim().length >= fence[1].length;
      const indent = new RegExp(`^\\s{0,${line.search(/\S/)}}`);
      const body = [];
      for (i++; i < lines.length && !closes(lines[i]); i++) body.push(lines[i].replace(indent, ''));
      i++;
      blocks.push(codeBlock(body, fence[2]));
    } else if (line.includes('|') && isRule(lines[i + 1])) {
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) rows.push(`<tr>${cells(lines[i]).map((cell) => `<td>${cell}</td>`).join('')}</tr>`);
      blocks.push(`<div class="md-table"><table><thead><tr>${head.map((cell) => `<th>${cell}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`);
    } else if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      // A numbered list keeps its numbers when the model splits it with blank lines or sub-points;
      // an indented list sits under the item above it.
      const ordered = /^\s*\d+\./.test(line);
      const start = ordered ? parseInt(line, 10) : 1;
      const nested = /^\s{2,}/.test(line) ? ' class="companion-sub"' : '';
      const items = [];
      while (i < lines.length && ITEM.test(lines[i]) && /^\s{2,}/.test(lines[i]) === Boolean(nested)) {
        const item = [lines[i++].replace(ITEM, '')];
        // An item can go on, indented, on the next lines.
        while (/^\s{2,}\S/.test(lines[i] ?? '') && !ITEM.test(lines[i]) && !FENCE.test(lines[i])) item.push(lines[i++].trim());
        items.push(`<li>${inline(item.join(' '))}</li>`);
      }
      blocks.push(ordered ? `<ol${nested}${start > 1 ? ` start="${start}"` : ''}>${items.join('')}</ol>` : `<ul${nested}>${items.join('')}</ul>`);
    } else if (/^\s*>/.test(line)) {
      const quote = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*>\s?/, ''));
      blocks.push(`<blockquote>${renderMarkdown(quote.join('\n'))}</blockquote>`);
    } else if (/^\s*#{1,6}\s/.test(line)) {
      blocks.push(`<p class="md-heading" data-level="${line.trim().match(/^#+/)[0].length}"><strong>${inline(line.replace(/^\s*#+\s*/, ''))}</strong></p>`);
      i++;
    } else if (line.trim() === '') {
      i++;
    } else {
      const para = [];
      const isTable = (at) => lines[at].includes('|') && isRule(lines[at + 1]);
      for (; i < lines.length && lines[i].trim() !== '' && !isTable(i) && !/^\s*(```|>|[-*]\s|\d+\.\s|#{1,6}\s)/.test(lines[i]); i++) para.push(lines[i]);
      blocks.push(`<p>${inline(para.join(' '))}</p>`);
    }
  }
  return blocks.join('');
}
