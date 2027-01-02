'use client';

/** The commit this dashboard was built from, where its build recorded it: what somebody who tells us of a problem was looking at. */

import { createContext, useContext, type ReactNode } from 'react';

const Build = createContext<string | null>(null);

/** Said once by the layout, which reads it where the dashboard runs. */
export function BuildProvider({ commit, children }: { commit: string | null; children: ReactNode }) {
  return <Build value={commit}>{children}</Build>;
}

export const useBuild = (): string | null => useContext(Build);
