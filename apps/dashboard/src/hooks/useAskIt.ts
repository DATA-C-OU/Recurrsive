'use client';

/**
 * @module useAskIt
 *
 * Asking what is typed somewhere else (the palette) as it stands: in the
 * panel beside the page that is open, or on the page of its own where there
 * is no room for one. Null where nobody answers.
 */

import { usePathname, useRouter } from 'next/navigation';
import { askedFrom, useAskPanel } from '@/components/ask/panel';
import { askNow, startAnew } from '@/lib/ask';
import { projectRefOf } from '@/lib/project-selection';
import { useAssistant } from './useAssistant';

/** Whether words read as a question or a request, not as the name of something: they end as one, or are three or more. */
export const readsAsAsked = (words: string): boolean => /\?$|\s\S+\s\S/.test(words.trim());

export function useAskIt(): ((question: string) => void) | null {
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const panel = useAskPanel();
  if (useAssistant()?.answers !== true) return null;
  return (question) => {
    startAnew();
    // Why it could not be asked is said where the answer would be
    void askNow(question, { project: projectRefOf(pathname) ?? undefined, page: askedFrom(pathname, null).page }).catch(() => undefined);
    if (!panel.offered) router.push('/ask');
    else if (!panel.open) panel.toggle();
  };
}
