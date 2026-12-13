import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Block, Inline } from '@/content/markdown';

function renderInline(nodes: Inline[], keyPrefix = ''): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}${index}`;
    if (node.type === 'text') return node.text;
    if (node.type === 'strong') return <strong key={key}>{renderInline(node.children, `${key}-`)}</strong>;
    if (node.type === 'em') return <em key={key}>{renderInline(node.children, `${key}-`)}</em>;
    const children = renderInline(node.children, `${key}-`);
    if (node.href.startsWith('/')) {
      return (
        <Link key={key} to={node.href}>
          {children}
        </Link>
      );
    }
    return (
      <a key={key} href={node.href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  });
}

/** An article's Markdown blocks, styled by `.article-prose` in index.css. */
export function ArticleBody({ blocks, lang }: { blocks: Block[]; lang: string }) {
  return (
    <div className="article-prose" lang={lang}>
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'h2':
            return (
              <h2 key={index} id={block.id}>
                {block.text}
              </h2>
            );
          case 'h3':
            return (
              <h3 key={index} id={block.id}>
                {block.text}
              </h3>
            );
          case 'p':
            return <p key={index}>{renderInline(block.children)}</p>;
          case 'quote':
            return (
              <blockquote key={index}>
                <p>{renderInline(block.children)}</p>
              </blockquote>
            );
          case 'ul':
            return (
              <ul key={index}>
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={index}>
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{renderInline(item)}</li>
                ))}
              </ol>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
