'use client';

/**
 * @module Auth card
 *
 * Shared layout for the public pages (login, first-run setup, invite).
 */

import { useEffect, type InputHTMLAttributes, type ReactNode } from 'react';
import { LogoMark } from './logo';

export const authButtonClass =
  'w-full rounded-lg border border-accent-purple bg-accent-purple py-2.5 text-sm font-semibold text-text-inverse transition-colors hover:bg-accent-purple-hover hover:border-accent-purple-hover disabled:cursor-not-allowed disabled:border-border disabled:bg-card disabled:text-text-muted';

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  // The tab says which public page this is, as every signed-in page does (components/header.tsx)
  useEffect(() => {
    document.title = `${title} · Recurrsive`;
  }, [title]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-base p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mb-4 inline-flex items-center gap-3">
            <LogoMark size="lg" />
            <h1 className="text-2xl font-bold text-text-primary">Recurrsive</h1>
          </div>
          <p className="text-sm text-text-secondary">{subtitle}</p>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-8 shadow-2xl">{children}</div>
      </div>
    </div>
  );
}

export function AuthField({
  id,
  label,
  hint,
  error,
  inputProps,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  inputProps: InputHTMLAttributes<HTMLInputElement>;
}) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-text-secondary">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="w-full rounded-lg border border-border bg-base px-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-purple/60 focus:outline-none"
        {...inputProps}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-text-secondary">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-state-danger">
          {error}
        </p>
      )}
    </div>
  );
}
