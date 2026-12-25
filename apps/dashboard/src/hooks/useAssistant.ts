'use client';

/**
 * @module useAssistant
 *
 * Whether questions are answered on this server, asked once for every place
 * that offers to ask: the navigation, the header, the palette and the first
 * page say it only where somebody answers.
 */

import { useEffect, useSyncExternalStore } from 'react';
import { getAssistant, type Assistant } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useKept } from './useKept';

let known: Assistant | null = null;
let asked = false;
const listeners = new Set<() => void>();

/** Asks again: an admin turned it on or off. */
export async function readAssistant(): Promise<void> {
  asked = true;
  try {
    known = await getAssistant();
  } catch {
    // Not known is not offered; the page of its own says why when it is opened
    asked = false;
  }
  for (const listener of [...listeners]) listener();
}

/** What is known of the assistant; null until it is. */
export function useAssistant(): Assistant | null {
  // Whoever is not signed in is not answered: asked once somebody is
  const signedIn = useAuth().user !== null;
  useEffect(() => {
    if (signedIn && !asked) void readAssistant();
  }, [signedIn]);
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, () => known, () => null);
}

/** Whether questions are answered, as it was the last time until it is known: a page that opens on the box does not move. */
export function useAsks(): boolean {
  const assistant = useAssistant();
  const [last, keep] = useKept('asks', ['no', 'yes']);
  const answers = assistant?.answers;
  useEffect(() => {
    if (answers !== undefined && (last === 'yes') !== answers) keep(answers ? 'yes' : 'no');
  }, [answers, last, keep]);
  return answers ?? last === 'yes';
}
