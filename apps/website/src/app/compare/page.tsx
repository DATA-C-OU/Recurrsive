import Link from 'next/link';
import { AboutPage } from '@/components/AboutPage';
import { HowItWasRead } from '@/components/AlternativePage';
import { Band } from '@/components/Band';
import { Table } from '@/components/DocPage';
import { Entries } from '@/components/Entries';
import { ALTERNATIVES, CHOOSE_THIS, QUESTIONS } from '@/lib/alternatives';
import { pageAt, pageMetadata } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/compare');

/** The questions whose answers stand beside each other here. */
const GLANCE = QUESTIONS.filter((q) => q.glance !== undefined);

const when = (choose: string): string => `Choose it when ${choose[0]!.toLowerCase()}${choose.slice(1)}`;

export default function ComparePage() {
  return (
    <>
      <AboutPage page={pageAt('/compare')} />
      <section className="container">
        <header className="band-head page-head">
          <h1>When to choose another tool, and when this one</h1>
          <p style={{ fontSize: '1.125rem' }}>
            {PRODUCT.name} reads four languages with a few dozen rules, puts what it finds in one order and checks that each fix landed. Others read more languages,
            find more kinds of problem, or know more about your team. Where one of them fits you better, this page says so.
          </p>
        </header>
        <div className="choices-list">
          <Entries
            title="h2"
            of={[
              ...ALTERNATIVES.map((t) => ({ title: t.name, says: when(t.choose), href: `/compare/${t.id}`, does: `${PRODUCT.name} vs ${t.name}` })),
              { title: PRODUCT.name, says: when(CHOOSE_THIS), href: '/docs/getting-started', does: 'Get started' },
            ]}
          />
        </div>
      </section>

      <Band title="At a glance" says="Each tool’s page has ten questions, the whole answers and where each was read." isQuiet>
        <Table
          label={`${PRODUCT.name} and the alternatives`}
          head={['Tool', ...GLANCE.map((q) => q.glance ?? '')]}
          rows={[
            [<strong key="us">{PRODUCT.name}</strong>, ...GLANCE.map((q) => q.short ?? '')],
            ...ALTERNATIVES.map((t) => [<Link key={t.id} href={`/compare/${t.id}`}>{t.name}</Link>, ...GLANCE.map((q) => t.answers[q.id].short ?? '')]),
          ]}
        />
      </Band>

      <Band title="How this was read">
        <HowItWasRead />
      </Band>
    </>
  );
}
