// The model's answer as HTML, for the chat's bubbles. Only the little Markdown an answer uses: paragraphs,
// lists, code blocks, inline code, bold, italics, quotes and links. Everything is escaped first, so a page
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

/** @param {string} markdown */
export function renderMarkdown(markdown) {
  const blocks = [];
  const lines = (markdown || '').replace(/\r/g, '').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      const body = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i]);
      i++;
      blocks.push(`<pre><code>${escape(body.join('\n'))}</code></pre>`);
    } else if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      // A numbered list keeps its numbers when the model splits it with blank lines or sub-points;
      // an indented list sits under the item above it.
      const ordered = /^\s*\d+\./.test(line);
      const start = ordered ? parseInt(line, 10) : 1;
      const nested = /^\s{2,}/.test(line) ? ' class="companion-sub"' : '';
      const items = [];
      for (; i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i]) && /^\s{2,}/.test(lines[i]) === Boolean(nested); i++) items.push(`<li>${inline(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''))}</li>`);
      blocks.push(ordered ? `<ol${nested}${start > 1 ? ` start="${start}"` : ''}>${items.join('')}</ol>` : `<ul${nested}>${items.join('')}</ul>`);
    } else if (/^\s*>/.test(line)) {
      const quote = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*>\s?/, ''));
      blocks.push(`<blockquote>${inline(quote.join(' '))}</blockquote>`);
    } else if (/^#{1,6}\s/.test(line)) {
      blocks.push(`<p><strong>${inline(line.replace(/^#+\s*/, ''))}</strong></p>`);
      i++;
    } else if (line.trim() === '') {
      i++;
    } else {
      const para = [];
      for (; i < lines.length && lines[i].trim() !== '' && !/^\s*(```|>|[-*]\s|\d+\.\s|#{1,6}\s)/.test(lines[i]); i++) para.push(lines[i]);
      blocks.push(`<p>${inline(para.join(' '))}</p>`);
    }
  }
  return blocks.join('');
}
