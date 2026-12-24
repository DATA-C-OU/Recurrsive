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
import { WithShortcuts } from '@/components/shortcuts-help';
import { useTheme } from '@/components/theme-choice';

export function Providers({ children }: { children: ReactNode }) {
  // Every page follows the theme, whichever tab it is chosen in, signed in or not
  useTheme();
  return (
    <AuthProvider>
      <AuthGuard>
        <LiveProvider>
          <ProjectsProvider>
            <WithShortcuts>
              {children}
              <SaidBar />
            </WithShortcuts>
          </ProjectsProvider>
        </LiveProvider>
      </AuthGuard>
    </AuthProvider>
  );
}
