/**
 * @module Logo
 *
 * The product's mark, one drawing for every place it appears (the sidebar,
 * the sign-in, setup and invitation pages).
 */

import { Zap } from 'lucide-react';
import clsx from 'clsx';

export function LogoMark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <div
      className={clsx(
        'flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-purple-600 to-pink-600',
        size === 'lg' ? 'h-10 w-10' : 'h-9 w-9',
      )}
    >
      <Zap className={size === 'lg' ? 'h-5 w-5 text-white' : 'h-[18px] w-[18px] text-white'} aria-hidden="true" />
    </div>
  );
}
