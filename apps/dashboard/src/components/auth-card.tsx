/**
 * @module Auth card
 *
 * Shared layout for the public pages (login, first-run setup, invite).
 */

import type { InputHTMLAttributes, ReactNode } from 'react';

export const authButtonClass =
  'w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60';

export function AuthCard({ subtitle, children }: { subtitle: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-base p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mb-4 inline-flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-purple-600 to-cyan-700">
              <span className="text-xl text-white" aria-hidden="true">
                ⟁
              </span>
            </div>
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
        className="w-full rounded-lg border border-border bg-base px-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-blue/60 focus:outline-none"
        {...inputProps}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-text-secondary">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-red-200">
          {error}
        </p>
      )}
    </div>
  );
}
