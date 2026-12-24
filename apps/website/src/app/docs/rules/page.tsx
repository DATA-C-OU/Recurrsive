import type { Metadata } from 'next';
import { Severity, Inline } from '@/components/Result';
import { DocPage, Section } from '@/components/DocPage';
import { ANALYZERS, JUDGED, percent, RULES, type Rule } from '@/lib/results';

export const metadata: Metadata = {
  title: 'The rules · Docs',
  description: `The ${RULES.length} rules Recurrsive checks: what each finds, how sure it is and why, the languages it reads and how to fix what it finds.`,
};

function RuleEntry({ rule: r }: { rule: Rule }) {
  return (
    <article id={r.id} className="rule">
      <h3>{r.title}</h3>
      <p className="facts">
        <Severity severity={r.severity} />
        <span>{percent(r.precision)} precision, {r.judged ? 'from findings judged' : 'its author’s estimate'}</span>
        <span>{r.languages ? r.languages.join(', ') : 'Any language'}</span>
        <code className="inline-code">{r.id}</code>
      </p>
      <p><Inline text={r.why} /></p>
      <p><strong>Fix.</strong> <Inline text={r.fix} /></p>
      <details className="more"><summary>What it looks at</summary><p><Inline text={r.basis} /></p></details>
    </article>
  );
}

export default function RulesPage() {
  return (
    <DocPage
      badge="The rules"
      title={`${RULES.length} rules, each with how sure it is and why`}
      intro={
        <p>
          This is the catalog the product runs, printed from it. Precision is the share of a rule&apos;s findings expected to be right:
          for {JUDGED} rules it was brought to what reviewers judged of their findings, for the others it is their author&apos;s estimate, and your own
          accept and reject decisions move it for your project. Severity is a rule&apos;s usual one; a finding can be milder where the code says so.
        </p>
      }
    >
      <nav aria-label="Analyzers">
        <ul className="jump">{ANALYZERS.map((a) => <li key={a.id}><a href={`#${a.id}`}>{a.name}</a> <span>{a.rules.length}</span></li>)}</ul>
      </nav>
      {ANALYZERS.map((a) => (
        <Section key={a.id} id={a.id} title={a.name}>
          <p>{a.description}</p>
          {a.rules.map((r) => <RuleEntry key={r.id} rule={r} />)}
        </Section>
      ))}
    </DocPage>
  );
}
