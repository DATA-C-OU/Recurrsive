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
import { PersonalProvider } from '@/lib/personal';

export function Providers({ personal, children }: { personal: boolean; children: ReactNode }) {
  // Every page follows the theme, whichever tab it is chosen in, signed in or not
  useTheme();
  return (
    <PersonalProvider personal={personal}>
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
    </PersonalProvider>
  );
}
