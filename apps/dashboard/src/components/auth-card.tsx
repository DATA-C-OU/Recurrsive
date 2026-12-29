'use client';

/**
 * @module Auth card
 *
 * Shared layout for the public pages (login, first-run setup, a link to join or to a new password).
 */

import type { InputHTMLAttributes, ReactNode } from 'react';
import { buttonClass } from './button-class';
import { LogoMark } from './logo';
import { inputClass } from './page';
import { TabTitle } from './tab-title';
import { PRODUCT } from '@/lib/product';

/** The one thing to press on a public page, as wide as its fields. */
export const authButtonClass = `${buttonClass('primary')} w-full`;

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
      {/* The tab says which public page this is, as every signed-in page does (components/header.tsx) */}
      <TabTitle title={title} />
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mb-4 inline-flex items-center gap-3">
            <LogoMark size="lg" />
            <h1 className="text-2xl font-bold text-ink">{PRODUCT.name}</h1>
          </div>
          <p className="text-sm text-muted">{subtitle}</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-8 shadow-lg">{children}</div>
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
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-muted">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={inputClass}
        {...inputProps}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
