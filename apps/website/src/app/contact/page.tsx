import { AboutPage } from '@/components/AboutPage';
import { Entries } from '@/components/Entries';
import { pageAt, pageMetadata, partAddress } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/contact');

const CHANNELS = [
  {
    title: 'Report a wrong rule',
    says: 'It found what is not there (a false positive), missed what is, or advised the wrong fix. Show it in a few lines made up for it: they become a case the rule is tested on.',
    href: PRODUCT.tell('wrong-rule'),
    does: 'Say which rule',
  },
  {
    title: 'Report a bug',
    says: 'A page, a command, an analysis or an installation that failed, or did not do what it says.',
    href: PRODUCT.tell('problem'),
    does: 'Say what happened',
  },
  {
    title: 'Say what is missing',
    says: 'What you wanted to get done, and could not.',
    href: PRODUCT.tell('idea'),
    does: 'Say what you wanted',
  },
  {
    title: 'Ask a question',
    says: 'Search existing issues first; if nothing matches, open one labeled as a question.',
    href: `${PRODUCT.source}/issues`,
    does: 'Browse issues',
  },
  {
    title: 'Report a security vulnerability',
    says: 'Do not open a public issue. Use GitHub private vulnerability reporting for this repository.',
    href: `${PRODUCT.source}/security/advisories/new`,
    does: 'Report privately',
  },
  {
    title: 'Contribute',
    says: 'Read the development guide, then open a pull request against the repository.',
    href: PRODUCT.source,
    does: 'View repository',
  },
];

export default function ContactPage() {
  return (
    <div className="container column">
      <AboutPage page={pageAt('/contact')} />
      <header className="band-head page-head">
        <h1>Contact</h1>
        <p>{PRODUCT.name} is an open-source project in active development. All contact happens on GitHub, where nothing you send is lost and you are answered. Anybody can read it there, so leave out your own code and names.</p>
      </header>
      <Entries title="h2" of={CHANNELS.map((c) => ({ ...c, id: partAddress(c.title) }))} />
    </div>
  );
}
