import { AboutPage } from '@/components/AboutPage';
import { Entries } from '@/components/Entries';
import { pageAt, pageMetadata, partAddress } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/contact');

const CHANNELS = [
  {
    title: 'Report a bug or request a feature',
    says: 'Open a GitHub issue. Include the command you ran, the output, and your environment.',
    href: `${PRODUCT.source}/issues/new/choose`,
    does: 'Open an issue',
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
        <p>{PRODUCT.name} is an open-source project in active development. All contact happens on GitHub, so nothing you send is lost.</p>
      </header>
      <Entries title="h2" of={CHANNELS.map((c) => ({ ...c, id: partAddress(c.title) }))} />
    </div>
  );
}
