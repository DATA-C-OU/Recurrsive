/**
 * Whether this dashboard is one person's, on the computer they sit at (the
 * command line's `open` started it): there is nobody else to invite, no
 * account to sign in to or out of, and nothing that reaches it from outside.
 * What is for several people, or for a server that is hosted, is not shown.
 */

'use client';

import { createContext, useContext, type ReactNode } from 'react';

const Personal = createContext(false);

/** Said once by the layout, which reads it where the dashboard runs. */
export function PersonalProvider({ personal, children }: { personal: boolean; children: ReactNode }) {
  return <Personal value={personal}>{children}</Personal>;
}

export const usePersonal = (): boolean => useContext(Personal);
