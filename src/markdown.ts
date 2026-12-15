/**
 * A small, safe Markdown renderer for answers: everything is HTML-escaped first, then a few
 * patterns (code, bold, italics, lists, headings, links) are turned into tags. No HTML from the
 * AI ever reaches the page unescaped.
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(s: string) {
  return s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

export function renderMarkdown(src: string): string {
  const out: string[] = [];
  const parts = src.split(/```/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      const nl = part.indexOf('\n');
      const lang = nl > 0 ? part.slice(0, nl).trim() : '';
      const code = nl > 0 ? part.slice(nl + 1) : part;
      out.push(`<pre><code${lang ? ` data-lang="${esc(lang)}"` : ''}>${esc(code.replace(/\n$/, ''))}</code></pre>`);
      return;
    }
    let list: 'ul' | 'ol' | null = null;
    const close = () => list && (out.push(`</${list}>`), (list = null));
    for (const raw of esc(part).split('\n')) {
      const line = raw.trimEnd();
      const h = /^(#{1,3})\s+(.*)$/.exec(line);
      const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
      const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (h) (close(), out.push(`<h${h[1].length + 2}>${inline(h[2])}</h${h[1].length + 2}>`));
      else if (ul) (list !== 'ul' && (close(), out.push('<ul>'), (list = 'ul')), out.push(`<li>${inline(ul[1])}</li>`));
      else if (ol) (list !== 'ol' && (close(), out.push('<ol>'), (list = 'ol')), out.push(`<li>${inline(ol[1])}</li>`));
      else if (!line.trim()) close();
      else (close(), out.push(`<p>${inline(line)}</p>`));
    }
    close();
  });
  return out.join('');
}
