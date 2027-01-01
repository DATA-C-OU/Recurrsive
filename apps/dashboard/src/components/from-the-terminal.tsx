'use client';

import { AuthCard } from '@/components/auth-card';
import { ToCopy } from '@/components/to-copy';
import { PRODUCT } from '@/lib/product';

/** On a person's own computer nobody has a password: the terminal lets their browser in. */
export function FromTheTerminal() {
  return (
    <AuthCard title={PRODUCT.name} subtitle="What to fix first, with the evidence.">
      <h2 className="mb-2 text-lg font-semibold text-ink">Open it from a terminal</h2>
      <p className="mb-4 text-sm text-muted">This browser is not let in yet, or not any more. In a project of yours, on this computer:</p>
      <ToCopy text={`${PRODUCT.command} open`} label="The command that opens it" name="the command" />
    </AuthCard>
  );
}
