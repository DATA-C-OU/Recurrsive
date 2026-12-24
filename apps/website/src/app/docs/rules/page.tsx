import { Fragment } from 'react';
import { Severity, Inline } from '@/components/Result';
import { DocPage, Section } from '@/components/DocPage';
import { ANALYZERS, JUDGED, percent, RULES, type Rule } from '@/lib/results';
import { pageMetadata } from '@/lib/pages';

export const metadata = pageMetadata('/docs/rules');

function RuleEntry({ rule: r }: { rule: Rule }) {
  return (
    <article id={r.id} className="entry">
      <h3>{r.title}</h3>
      <p className="facts">
        <Severity severity={r.severity} />
        <span>{percent(r.precision)} precision, {r.judged ? 'from findings judged' : 'its author’s estimate'}</span>
        <span>{r.languages ? r.languages.join(', ') : 'Any language'}</span>
        <code className="inline-code">{r.id}</code>
      </p>
      <p className="small">
        Also called {r.knownAs.map((k, i) => <Fragment key={k.name}>{i > 0 && ', '}{k.address ? <a href={k.address} target="_blank" rel="noopener noreferrer">{k.name}</a> : k.name}</Fragment>)}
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
      path="/docs/rules"
      title={`${RULES.length} rules, each with how sure it is and why`}
      intro={
        <p>
          This is the catalog the product runs, printed from it. Precision is the share of a rule&apos;s findings expected to be right:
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
