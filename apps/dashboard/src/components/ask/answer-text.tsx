'use client';

/**
 * @module Answer text
 *
 * An answer as it is written, in Markdown: its links lead to the pages they
 * name, in this tab, and nothing in it is HTML or loads a picture.
 */

import Link from 'next/link';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { afterSlashes } from '@/components/inline';

const wrapped = (children: unknown) => (typeof children === 'string' ? afterSlashes(children) : null);

const AS: Components = {
  a: ({ href = '', children }) => (href.startsWith('/') ? <Link href={href} className="text-link">{children}</Link> : <a href={href} target="_blank" rel="noreferrer" className="text-link">{children}</a>),
  code: ({ children, className }) => (className || (typeof children === 'string' && children.includes('\n'))
    ? <code className="font-mono text-xs">{children}</code>
    : <code className="rounded bg-fill px-1 py-0.5 font-mono text-[0.9em] break-words">{wrapped(children) ?? children}</code>),
  pre: ({ children }) => <pre className="overflow-x-auto rounded-lg border border-line bg-code p-3">{children}</pre>,
  // An answer stands under the page's own headings
  h1: ({ children }) => <p className="font-semibold">{children}</p>,
  h2: ({ children }) => <p className="font-semibold">{children}</p>,
  h3: ({ children }) => <p className="font-semibold">{children}</p>,
  h4: ({ children }) => <p className="font-semibold">{children}</p>,
  ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children, start }) => <ol start={start} className="list-decimal space-y-1 pl-5">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="space-y-2 border-l-2 border-edge pl-3 text-muted">{children}</blockquote>,
  table: ({ children }) => <div className="overflow-x-auto"><table className="text-left text-sm">{children}</table></div>,
  th: ({ children }) => <th className="border-b border-edge py-1.5 pr-4 font-medium">{children}</th>,
  td: ({ children }) => <td className="border-b border-line py-1.5 pr-4 align-top">{children}</td>,
};

export function AnswerText({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed text-ink wrap-anywhere">
      <Markdown remarkPlugins={[remarkGfm]} components={AS} skipHtml disallowedElements={['img']} unwrapDisallowed>{text}</Markdown>
    </div>
  );
}
