import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { rehypeAlignNumeric } from '@/lib/rehype-align-numeric';
import { cn } from '@/lib/utils';

const components: Components = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-2 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>,
  li: ({ children }) => <li>{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2">
      {children}
    </a>
  ),
  code: ({ children }) => (
    <code className="rounded bg-foreground/10 px-1 py-0.5 font-mono text-[0.85em]">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="mb-2 overflow-x-auto rounded bg-foreground/10 p-2 font-mono text-[0.85em] last:mb-0">
      {children}
    </pre>
  ),
  h1: ({ children }) => <p className="mb-2 font-semibold last:mb-0">{children}</p>,
  h2: ({ children }) => <p className="mb-2 font-semibold last:mb-0">{children}</p>,
  h3: ({ children }) => <p className="mb-2 font-semibold last:mb-0">{children}</p>,
  table: ({ children }) => (
    <div className="mb-2 overflow-x-auto rounded-lg border bg-background last:mb-0">
      <table className="w-full text-left text-[0.8125rem]">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b bg-muted text-muted-foreground">{children}</thead>
  ),
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr className="border-b last:border-0">{children}</tr>,
  th: ({ children, className }) => (
    <th className={cn('px-3 py-2 font-medium whitespace-nowrap', className)}>{children}</th>
  ),
  td: ({ children, className }) => (
    // The first column (usually a name) may wrap so more columns fit in the panel.
    <td className={cn('px-3 py-2 whitespace-nowrap first:whitespace-normal', className)}>
      {children}
    </td>
  ),
};

export function MarkdownMessage({ text }: { text: string }) {
  return (
    <div className="text-sm leading-relaxed [&>*:last-child]:mb-0">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeAlignNumeric]}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
