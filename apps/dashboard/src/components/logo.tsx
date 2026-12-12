/**
 * @module Logo
 *
 * The product's mark, one drawing for every place it appears (the sidebar,
 * the sign-in, setup and invitation pages, the browser's tab): `app/icon.svg`,
 * which the website serves too (a test holds the two files equal).
 */

import Image from 'next/image';

export function LogoMark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const px = size === 'lg' ? 40 : 36;
  // A drawing: nothing for the image optimizer to do
  return <Image src="/icon.svg" alt="" width={px} height={px} unoptimized className="shrink-0" />;
}
