import { Fragment, type ReactNode } from 'react';
import { openExternalUrl } from '../../../sandbox/ui/openExternal';
import { parseMarkdown, type InlineNode } from './markdown';
import styles from './WingmanMarkdown.module.scss';

function renderInline(nodes: readonly InlineNode[]): ReactNode {
  return nodes.map((node, i) => {
    switch (node.type) {
      case 'code': return <code key={i} className={styles.inlineCode}>{node.text}</code>;
      case 'bold': return <strong key={i}>{node.text}</strong>;
      case 'italic': return <em key={i}>{node.text}</em>;
      case 'link':
        return (
          <a
            key={i}
            href={node.href}
            target="_blank"
            rel="noreferrer noopener"
            className={styles.link}
            onClick={(e) => { e.preventDefault(); void openExternalUrl(node.href); }}
          >
            {node.text}
          </a>
        );
      default: return <Fragment key={i}>{node.text}</Fragment>;
    }
  });
}

/** Renders Wingman's markdown answer as React text nodes; no HTML is ever injected. */
export function WingmanMarkdown({ text }: { text: string }) {
  const blocks = parseMarkdown(text);
  return (
    <div className={`${styles.markdown} selectable`}>
      {blocks.map((block, i) => {
        switch (block.type) {
          case 'heading': {
            const Tag = block.level === 1 ? 'h3' : block.level === 2 ? 'h4' : 'h5';
            return <Tag key={i} className={styles.heading}>{renderInline(block.inline)}</Tag>;
          }
          case 'list': {
            const Tag = block.ordered ? 'ol' : 'ul';
            return (
              <Tag key={i} className={styles.list}>
                {block.items.map((item, j) => <li key={j}>{renderInline(item)}</li>)}
              </Tag>
            );
          }
          case 'code':
            return <pre key={i} className={styles.codeBlock}><code>{block.text}</code></pre>;
          default:
            return <p key={i} className={styles.paragraph}>{renderInline(block.inline)}</p>;
        }
      })}
    </div>
  );
}
