/**
 * The site's pictures: the product as it is, taken of it by
 * scripts/screens.mjs, and the illustrations of its idea, all of one paper
 * (docs/BRAND.md, "Imagery and illustration").
 */

import screens from '@/data/screens.json';

/** The illustrations, with the size of each. None says anything the words beside it do not: a screen reader is not told of them. */
const ART = {
  deep: [960, 960], turn: [800, 600], read: [800, 600], rank: [800, 600], check: [800, 600], yours: [800, 600], missing: [800, 600],
} as const satisfies Readonly<Record<string, readonly [number, number]>>;

export type ArtName = keyof typeof ART;

/** An illustration, cut out: it stands on a light and on a dark page. `isFirst` is for one that is seen as the page opens. */
export function Art({ name, isFirst = false }: { name: ArtName; isFirst?: boolean }) {
  const [width, height] = ART[name];
  return <img src={`/art/${name}.webp`} alt="" className="art" width={width} height={height} loading={isFirst ? 'eager' : 'lazy'} decoding="async" />;
}

/** A picture as it was taken: its size in the page's own pixels, and where in it the things the page speaks of are, in hundredths. */
interface Taken { width: number; height: number; points?: number[][] }

const SCREENS: Readonly<Record<keyof typeof screens, { wide: Taken; phone?: Taken }>> = screens;

/**
 * A picture of the product, in the theme the page is drawn in and, where one
 * was taken there, as a phone shows it to whoever reads this on a phone. Its
 * points are numbered as the list beside it is.
 */
export function Shot({ name, alt, isFirst = false }: { name: keyof typeof screens; alt: string; isFirst?: boolean }) {
  const { wide, phone } = SCREENS[name];
  const drawn = (theme: 'light' | 'dark') => (
    <picture className={`only-${theme}`}>
      {phone && <source media="(max-width: 640px)" srcSet={`/product/${name}-phone-${theme}.webp`} width={phone.width} height={phone.height} />}
      <img src={`/product/${name}-wide-${theme}.webp`} alt={alt} width={wide.width} height={wide.height} loading={isFirst && theme === 'light' ? 'eager' : 'lazy'} decoding="async" />
    </picture>
  );
  const points = (kind: 'wide' | 'phone', of: Taken) => of.points?.map(([x, y], i) => (
    <span key={`${kind}-${i}`} className={`numbered shot-point shot-point-${kind}`} aria-hidden="true" style={{ left: `${x}%`, top: `${y}%` }}>{i + 1}</span>
  ));
  return (
    <figure className="shot">
      {drawn('light')}
      {drawn('dark')}
      {points('wide', wide)}
      {phone && points('phone', phone)}
    </figure>
  );
}
