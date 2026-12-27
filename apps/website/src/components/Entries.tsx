import Link from 'next/link';

interface Entry { title: string; says: string; href: string; /** What pressing it does, where the title does not say so. */ does?: string; id?: string }

/** Places to go, one under another as an index has them: what each is called, and beside it what is there. The whole line leads to it. */
export function Entries({ of, title: Title }: { of: readonly Entry[]; title: 'h2' | 'h3' }) {
  return (
    <ul className="entries">
      {of.map(({ title, says, href, does, id }) => (
        <li key={href} id={id}>
          <Link href={href} {...(href.startsWith('/') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>
            <Title>{title}</Title>
            <div><p>{says}</p>{does && <p className="entries-does">{does}</p>}</div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
