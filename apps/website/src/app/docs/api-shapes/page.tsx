import Link from 'next/link';
import { DocPage, Section } from '@/components/DocPage';
import { ShapeEntry } from '@/components/Reference';
import { pageAt, pageMetadata } from '@/lib/pages';
import { SHAPES } from '@/lib/references';

export const metadata = pageMetadata('/docs/api-shapes');

/** The shapes by the letter they begin with: a page of a hundred is looked up, not read. */
const LETTERS = [...new Set(SHAPES.map((s) => s.name.charAt(0)))].map((letter) => ({ letter, shapes: SHAPES.filter((s) => s.name.startsWith(letter)) }));

export default function ApiShapesPage() {
  return (
    <DocPage
      page={pageAt('/docs/api-shapes')}
      title="What API answers hold"
      intro={
        <p>
          The {SHAPES.length} shapes the answers in the <Link href="/docs/api-reference">API reference</Link> are made of, each described once,
          read from the code that answers. In the OpenAPI document at <code>/api/v1/openapi.json</code> they are the schemas under the same
          names, which a client generator turns into types.
        </p>
      }
    >
      {LETTERS.map(({ letter, shapes }) => (
        <Section key={letter} id={`shapes-${letter.toLowerCase()}`} title={shapes.length > 1 ? `${shapes[0]?.name} to ${shapes.at(-1)?.name}` : shapes[0]?.name ?? letter}>
          {shapes.map((s) => <ShapeEntry key={s.name} shape={s} />)}
        </Section>
      ))}
    </DocPage>
  );
}
