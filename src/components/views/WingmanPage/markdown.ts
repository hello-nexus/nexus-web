// Minimal markdown subset for Wingman answers, parsed to a plain AST so the
// renderer only ever emits React text nodes and a fixed set of elements.

export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'link'; text: string; href: string };

export type BlockNode =
  | { type: 'paragraph'; inline: InlineNode[] }
  | { type: 'heading'; level: 1 | 2 | 3; inline: InlineNode[] }
  | { type: 'list'; ordered: boolean; items: InlineNode[][] }
  | { type: 'code'; text: string };

const INLINE_PATTERN = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/g;

export function parseInline(source: string): InlineNode[] {
  const out: InlineNode[] = [];
  let last = 0;
  for (const m of source.matchAll(INLINE_PATTERN)) {
    const start = m.index ?? 0;
    if (start > last) out.push({ type: 'text', text: source.slice(last, start) });
    if (m[1] !== undefined) out.push({ type: 'code', text: m[1] });
    else if (m[2] !== undefined) out.push({ type: 'bold', text: m[2] });
    else if (m[3] !== undefined) out.push({ type: 'italic', text: m[3] });
    else out.push({ type: 'link', text: m[4], href: m[5] });
    last = start + m[0].length;
  }
  if (last < source.length) out.push({ type: 'text', text: source.slice(last) });
  return out;
}

const FENCE = /^```/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

export function parseMarkdown(source: string): BlockNode[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: BlockNode[] = [];
  let para: string[] = [];

  const flushPara = () => {
    if (para.length === 0) return;
    blocks.push({ type: 'paragraph', inline: parseInline(para.join('\n')) });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE.test(line)) {
      flushPara();
      const code: string[] = [];
      i++;
      while (i < lines.length && !FENCE.test(lines[i])) code.push(lines[i++]);
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }
    if (line.trim() === '') {
      flushPara();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flushPara();
      blocks.push({ type: 'heading', level: Math.min(heading[1].length, 3) as 1 | 2 | 3, inline: parseInline(heading[2]) });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const item = bullet ?? numbered;
    if (item) {
      flushPara();
      const ordered = !bullet;
      const prev = blocks[blocks.length - 1];
      const inline = parseInline(item[1]);
      if (prev?.type === 'list' && prev.ordered === ordered && lines[i - 1]?.trim() !== '') prev.items.push(inline);
      else blocks.push({ type: 'list', ordered, items: [inline] });
      continue;
    }
    para.push(line);
  }
  flushPara();
  return blocks;
}
