/**
 * @module Logo
 *
 * The product's mark, one drawing for every place it appears (the sidebar,
 * the sign-in, setup and invitation pages, the browser's tab), and the
 * website's too: it comes with the page, not after it.
 */

import Image from 'next/image';
import { MARK } from '../../../../packages/brand/mark';

export function LogoMark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const px = size === 'lg' ? 40 : 26;
  // A drawing: nothing for the image optimizer to do
  return <Image src={MARK} alt="" width={px} height={px} unoptimized loading="eager" decoding="sync" className="shrink-0" />;
}
