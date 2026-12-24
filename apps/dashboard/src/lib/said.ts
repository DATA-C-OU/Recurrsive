/**
 * @module Said
 *
 * What the product says it did, once, at the foot of the page, with the way
 * back when there is one. The latest replaces the one before.
 */

export interface Said {
  text: string;
  /** Takes it back; what it throws is said in its place. */
  undo?: () => Promise<void>;
}

let current: Said | null = null;
const listeners = new Set<() => void>();

export function say(said: Said | null): void {
  current = said;
  for (const listener of [...listeners]) listener();
}

export const whatWasSaid = (): Said | null => current;

export function onSaid(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
