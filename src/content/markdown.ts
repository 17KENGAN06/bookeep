/**
 * A small Markdown subset for articles, shared by the app (React) and the build (static HTML for
 * crawlers). Keep this file free of `@/` imports and browser globals: Node loads it at build time.
 *
 * Supported: `## heading`, `### heading`, paragraphs, `- list`, `1. list`, `> quote`,
 * `**bold**`, `*italic*` and `[text](/link)`.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'link'; href: string; children: Inline[] };

export type Block =
  | { type: 'h2' | 'h3'; text: string; id: string }
  | { type: 'p'; children: Inline[] }
  | { type: 'quote'; children: Inline[] }
  | { type: 'ul' | 'ol'; items: Inline[][] };

const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(([^)\s]+)\)/;

export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  let rest = source;
  while (rest) {
    const match = INLINE.exec(rest);
    if (!match) {
      out.push({ type: 'text', text: rest });
      break;
    }
    if (match.index > 0) out.push({ type: 'text', text: rest.slice(0, match.index) });
    if (match[1] !== undefined) out.push({ type: 'strong', children: parseInline(match[1]) });
    else if (match[2] !== undefined) out.push({ type: 'em', children: parseInline(match[2]) });
    else out.push({ type: 'link', href: match[4], children: parseInline(match[3]) });
    rest = rest.slice(match.index + match[0].length);
  }
  return out;
}

export function slugify(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  let paragraph: string[] = [];
  let list: { type: 'ul' | 'ol'; items: string[] } | null = null;
  let quote: string[] = [];

  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'p', children: parseInline(paragraph.join(' ')) });
    if (list) blocks.push({ type: list.type, items: list.items.map(parseInline) });
    if (quote.length) blocks.push({ type: 'quote', children: parseInline(quote.join(' ')) });
    paragraph = [];
    list = null;
    quote = [];
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const heading = /^(#{2,3})\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      const text = heading[2].trim();
      blocks.push({ type: heading[1].length === 2 ? 'h2' : 'h3', text, id: slugify(text) });
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || numbered) {
      const type = bullet ? 'ul' : 'ol';
      if (paragraph.length || quote.length || (list && list.type !== type)) flush();
      list ??= { type, items: [] };
      list.items.push((bullet ?? numbered)![1]);
      continue;
    }
    const quoted = /^>\s?(.*)$/.exec(line);
    if (quoted) {
      if (paragraph.length || list) flush();
      quote.push(quoted[1]);
      continue;
    }
    if (list) {
      // A wrapped list line continues the last item.
      const items: string[] = (list as { items: string[] }).items;
      items[items.length - 1] += ` ${line}`;
      continue;
    }
    if (quote.length) flush();
    paragraph.push(line);
  }
  flush();
  return blocks;
}

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function inlineToHtml(nodes: Inline[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') return escapeHtml(node.text);
      if (node.type === 'strong') return `<strong>${inlineToHtml(node.children)}</strong>`;
      if (node.type === 'em') return `<em>${inlineToHtml(node.children)}</em>`;
      return `<a href="${escapeHtml(node.href)}">${inlineToHtml(node.children)}</a>`;
    })
    .join('');
}

export function inlineToText(nodes: Inline[]): string {
  return nodes.map((node) => (node.type === 'text' ? node.text : inlineToText(node.children))).join('');
}

export function blocksToHtml(blocks: Block[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'h2':
        case 'h3':
          return `<${block.type} id="${escapeHtml(block.id)}">${escapeHtml(block.text)}</${block.type}>`;
        case 'p':
          return `<p>${inlineToHtml(block.children)}</p>`;
        case 'quote':
          return `<blockquote><p>${inlineToHtml(block.children)}</p></blockquote>`;
        default:
          return `<${block.type}>${block.items.map((item) => `<li>${inlineToHtml(item)}</li>`).join('')}</${block.type}>`;
      }
    })
    .join('\n');
}

/** Words in the article, for the reading time and Article structured data. */
export function wordCount(blocks: Block[]) {
  const text = blocks
    .map((block) => {
      if (block.type === 'h2' || block.type === 'h3') return block.text;
      if (block.type === 'ul' || block.type === 'ol') return block.items.map(inlineToText).join(' ');
      return inlineToText(block.children);
    })
    .join(' ');
  return text.split(/\s+/).filter(Boolean).length;
}
