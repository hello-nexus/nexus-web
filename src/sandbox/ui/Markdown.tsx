// Renders `ui-markdown`: the parsed tree becomes React elements, so community text is only ever a
// text node. A link opens through the same system-browser path as `Text` `href`.

import { Fragment, useContext, useMemo, type CSSProperties, type ReactNode } from 'react';
import type { HostProps } from './components';
import { parseMarkdown, type Block, type Inline } from './markdownParser';
import { cssSize, textToneVar } from './tokens';
import { openExternalUrl } from './openExternal';
import { SdkAppIdContext } from '../appIdContext';

const HEADING_SCALE: Record<1 | 2 | 3, string> = { 1: '1.5em', 2: '1.25em', 3: '1.1em' };
const CODE_STYLE: CSSProperties = {
  fontFamily: 'ui-monospace, monospace', fontSize: '0.92em', padding: '0 4px', borderRadius: 4, background: 'var(--border, rgba(128,128,128,0.25))',
};

function Inlines({ nodes, appId }: { nodes: Inline[]; appId: string | undefined }): ReactNode {
  return nodes.map((n, i) => {
    switch (n.t) {
      case 'text': return <Fragment key={i}>{n.v}</Fragment>;
      case 'strong': return <strong key={i}><Inlines nodes={n.c} appId={appId} /></strong>;
      case 'em': return <em key={i}><Inlines nodes={n.c} appId={appId} /></em>;
      case 'code': return <code key={i} style={CODE_STYLE}>{n.v}</code>;
      default: {
        const open = () => { void openExternalUrl(n.href, appId); };
        return (
          <span
            key={i}
            role="link"
            tabIndex={0}
            style={{ color: 'var(--accent, currentColor)', textDecoration: 'underline', cursor: 'pointer' }}
            onClick={open}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); open(); } }}
          >
            <Inlines nodes={n.c} appId={appId} />
          </span>
        );
      }
    }
  });
}

function BlockView({ block, appId }: { block: Block; appId: string | undefined }) {
  switch (block.t) {
    case 'h': {
      const Tag = (`h${block.level}`) as 'h1' | 'h2' | 'h3';
      return <Tag style={{ margin: 0, fontSize: HEADING_SCALE[block.level], fontWeight: 700, lineHeight: 1.25 }}><Inlines nodes={block.c} appId={appId} /></Tag>;
    }
    case 'ul':
    case 'ol': {
      const Tag = block.t;
      return (
        <Tag start={block.t === 'ol' ? block.start : undefined} style={{ margin: 0, paddingLeft: 22 }}>
          {block.items.map((it, i) => <li key={i}><Inlines nodes={it} appId={appId} /></li>)}
        </Tag>
      );
    }
    default:
      return <p style={{ margin: 0 }}><Inlines nodes={block.c} appId={appId} /></p>;
  }
}

export function MarkdownHost(p: HostProps) {
  const appId = useContext(SdkAppIdContext);
  const value = typeof p.value === 'string' ? p.value : '';
  const blocks = useMemo(() => parseMarkdown(value), [value]);
  const size = typeof p.size === 'number' || typeof p.size === 'string' ? cssSize(p.size) : undefined;
  return (
    <div
      style={{
        display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, overflowWrap: 'anywhere',
        color: textToneVar(typeof p.tone === 'string' ? p.tone : undefined, 'var(--text, currentColor)'),
        fontSize: size,
      }}
    >
      {blocks.map((b, i) => <BlockView key={i} block={b} appId={appId} />)}
    </div>
  );
}
