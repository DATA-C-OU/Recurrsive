'use client';

/**
 * @module Role field
 *
 * Where a role is chosen (a new account, an invitation, an identity
 * provider's default): the roles by name, with what the chosen one may do
 * said under it, so nobody grants admin thinking it means "can see more".
 */

import { inputClass } from '@/components/page';
import type { Role } from '@/lib/auth-context';
import { humanize } from '@/lib/format';
import { ROLES, ROLE_MEANING, roleOf } from '@/lib/navigation';

export function RoleField({ value, onChange, label = 'Role', className }: { value: Role; onChange: (role: Role) => void; label?: string; className?: string }) {
  return (
    <label className={className ?? 'text-xs text-text-secondary'}>
      <span className="mb-1 block">{label}</span>
      <select value={value} onChange={(e) => onChange(roleOf(e.target.value) ?? value)} className={inputClass}>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {humanize(r)}
          </option>
        ))}
      </select>
      <span className="mt-1 block max-w-sm text-[11px] leading-snug">{ROLE_MEANING[value]}</span>
    </label>
  );
}
