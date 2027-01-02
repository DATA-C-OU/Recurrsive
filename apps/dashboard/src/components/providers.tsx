/**
 * @module Dashboard Providers
 *
 * Client-side wrapper combining all context providers.
 * Used in the root layout to wrap the application.
 *
 * @packageDocumentation
 */

'use client';

import type { ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth-context';
import { AuthGuard } from '@/components/auth-guard';
import { ProjectsProvider } from '@/lib/projects-context';
import { LiveProvider } from '@/lib/live';
import { SaidBar } from '@/components/said';
import { WithActions } from '@/components/with-actions';
import { useTheme } from '@/components/theme-choice';
import { BuildProvider } from '@/lib/build';
import { PersonalProvider } from '@/lib/personal';

export function Providers({ personal, commit, children }: { personal: boolean; commit: string | null; children: ReactNode }) {
  // Every page follows the theme, whichever tab it is chosen in, signed in or not
  useTheme();
  return (
    <BuildProvider commit={commit}><PersonalProvider personal={personal}>
      <AuthProvider>
        <AuthGuard>
          <LiveProvider>
            <ProjectsProvider>
              <WithActions>
                {children}
                <SaidBar />
              </WithActions>
            </ProjectsProvider>
          </LiveProvider>
        </AuthGuard>
      </AuthProvider>
    </PersonalProvider></BuildProvider>
  );
}
