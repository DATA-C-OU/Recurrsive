import Link from 'next/link';
import { AboutPage } from '@/components/AboutPage';
import { Inline } from '@/components/Result';
import { CHANGES } from '@/data/changes';
import { dated } from '@/lib/results';
import { pageAt, pageMetadata, partAddress } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/changelog');

export default function ChangelogPage() {
  return (
    <div className="container column">
      <AboutPage page={pageAt('/changelog')} />
      <header className="band-head page-head">
        <h1>Changelog</h1>
        <p>
          What changed for whoever uses it, newest first. No version has been released yet: you build the command line from source, and everything below is in it.
          The repository&apos;s <a href={`${PRODUCT.source}/blob/main/CHANGELOG.md`} target="_blank" rel="noopener noreferrer">CHANGELOG.md</a> is the full record.
        </p>
      </header>
      {CHANGES.map(({ on, changes }) => (
        <section key={on} className="changes">
          <h2><time dateTime={on}>{dated(on)}</time></h2>
          <div>
            {changes.map((c) => (
              <article key={c.what} id={partAddress(c.what)}>
                <h3><a href={`#${partAddress(c.what)}`}>{c.what}</a></h3>
                <p>
                  <Inline text={c.says} />
                  {c.see && <> <Link href={c.see}>{pageAt(c.see).title}</Link></>}
                </p>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
