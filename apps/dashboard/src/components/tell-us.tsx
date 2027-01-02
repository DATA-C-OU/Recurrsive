'use client';

/**
 * The way to tell the product's makers that something is wrong. It opens a
 * form on their public tracker, in another tab, with the rule or the page,
 * and the version, filled in: the product's own names, never a project's, an
 * opportunity's or a person's, for anybody can read it there.
 */

import type { ReactNode } from 'react';
import { useParams, usePathname } from 'next/navigation';
import { useBuild } from '@/lib/build';
import { PRODUCT } from '@/lib/product';

/** The page somebody is on, with what names their own things left out: `/projects/…/opportunities/…`. */
export function pageKind(pathname: string, params: Readonly<Record<string, string | string[] | undefined>>): string {
  const theirs = new Set(Object.values(params).flat().filter((v) => v !== undefined).flatMap((v) => [v, encodeURIComponent(v)]));
  return pathname.split('/').map((part) => (theirs.has(part) ? '…' : part)).join('/');
}

/** Where to tell it, from the page somebody is on. */
export function useTellUs(rule?: string): string {
  const [pathname, params, commit] = [usePathname(), useParams(), useBuild()];
  const version = commit ? { version: commit.slice(0, 12) } : {};
  return rule ? PRODUCT.tell('wrong-rule', { rule, ...version }) : PRODUCT.tell('problem', { where: `Dashboard, ${pageKind(pathname, params ?? {})}`, ...version });
}

export function TellUs({ rule, children, className = 'text-link' }: { rule?: string; children: ReactNode; className?: string }) {
  return <a href={useTellUs(rule)} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>;
}
