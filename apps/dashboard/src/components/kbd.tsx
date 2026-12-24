import type { ReactNode } from 'react';
import clsx from 'clsx';

/** A key as it is on the keyboard; not shown where there is likely none to press (`always` where the keys are what is asked for). */
export function Kbd({ children, always = false }: { children: ReactNode; always?: boolean }) {
  return <kbd className={clsx('shrink-0 rounded border border-edge bg-raised px-1.5 py-0.5 font-sans text-xs text-ink', !always && 'pointer-coarse:hidden')}>{children}</kbd>;
}
