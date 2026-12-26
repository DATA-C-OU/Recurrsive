import Link from 'next/link';
import { Inline } from '@/components/Result';
import { DocPage, Section } from '@/components/DocPage';
import { RuleFacts } from '@/components/RulePage';
import { ANALYZERS, JUDGED, RULES, type Rule } from '@/lib/results';
import { pageAt, pageMetadata } from '@/lib/pages';

export const metadata = pageMetadata('/docs/rules');

function RuleEntry({ rule: r }: { rule: Rule }) {
  return (
    <article id={r.id} className="entry">
      <h3><Link href={r.page}>{r.title}</Link></h3>
      <RuleFacts rule={r} />
      <p><Inline text={r.why} /></p>
    </article>
  );
}

export default function RulesPage() {
  return (
    <DocPage
      page={pageAt('/docs/rules')}
      title={`${RULES.length} rules, each with how sure it is and why`}
      intro={
        <p>
          This is the catalog the product runs, printed from it. Each rule has a page with an example: what it finds, and the
          same code done as it advises. Precision is the share of a rule&apos;s findings expected to be right:
          for {JUDGED} rules it was brought to what reviewers judged of their findings, for the others it is their author&apos;s estimate, and your own
          accept and reject decisions move it for your project. Severity is a rule&apos;s usual one; a finding can be milder where the code says so.
        </p>
      }
    >
      {ANALYZERS.map((a) => (
        <Section key={a.id} id={a.id} title={a.name}>
          <p>{a.description}</p>
          {a.rules.map((r) => <RuleEntry key={r.id} rule={r} />)}
        </Section>
      ))}
    </DocPage>
  );
}
