/**
 * A rule's own page: why it matters and what others call it, how it is fixed,
 * the code before and after in an example, how it knows and how sure it is,
 * and how to leave it out. Drawn from the catalog the product runs, and from examples the rule
 * itself checked.
 */

import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { Code, DocPage, Section } from '@/components/DocPage';
import { Change, Inline, Severity } from '@/components/Result';
import type { RulePage as Page } from '@/lib/pages';
import { examplesOf, percent, type Rule, type RuleExample } from '@/lib/results';
import { PRODUCT } from '@/lib/product';

/** Severity, how sure it is, what it reads and its id: what stands under a rule's name wherever it is listed. */
export function RuleFacts({ rule: r }: { rule: Rule }) {
  return (
    <p className="facts">
      <Severity severity={r.severity} />
      <span>{percent(r.precision)} precision, {r.judged ? 'from findings judged' : 'its author’s estimate'}</span>
      <span>{r.languages ? r.languages.join(', ') : 'Any language'}</span>
      <code className="inline-code">{r.id}</code>
    </p>
  );
}

/** What the git history says, for a rule that reads it. */
const History = ({ says, children }: { says: string; children: string }) => (
  <figure className="place">
    <figcaption><span>{says}</span></figcaption>
    <pre className="printed" role="region" aria-label={says} tabIndex={0}>{children}</pre>
  </figure>
);

function ExampleShown({ example: e }: { example: RuleExample }) {
  return (
    <div className="example">
      {e.files.map((f) => <Change key={f.file} file={f.file} lines={f.lines} />)}
      {e.history !== undefined && <History says="Its history, when it is found">{e.history}</History>}
      {e.later !== undefined && <History says="Its history, once it is settled">{e.later}</History>}
    </div>
  );
}

/** Its examples: each language a part of its own where there are several. */
function Examples({ examples }: { examples: readonly RuleExample[] }): ReactNode {
  const [only] = examples;
  if (only && examples.length === 1) return <ExampleShown example={only} />;
  return examples.map((e) => <Section key={e.language} level={3} title={`In ${e.language}`}><ExampleShown example={e} /></Section>);
}

/** What the rest of the world calls the problem: what somebody searched for, who may not know our name for it. */
const AlsoCalled = ({ names }: { names: Page['rule']['knownAs'] }) => (
  <p>
    Also called {names.map((k, i) => <Fragment key={k.name}>{i > 0 && ', '}{k.address ? <a href={k.address} target="_blank" rel="noopener noreferrer">{k.name}</a> : k.name}</Fragment>)}.
  </p>
);

export function RulePage({ page }: { page: Page }) {
  const r = page.rule;
  return (
    <DocPage page={page} intro={<><p><Inline text={r.why} /></p><AlsoCalled names={r.knownAs} /><RuleFacts rule={r} /></>}>
      <Section title="How to fix it">
        <p><Inline text={r.fix} /></p>
        {r.checkYourself && <p><strong>Check yourself:</strong> <Inline text={r.checkYourself} /> An analysis verifies that the code is right, and cannot see this.</p>}
      </Section>
      <Section title="Before and after">
        <p>A minus marks what the rule finds, a plus what it advises. Each time {PRODUCT.name} is built the rule reads both sides: it has to find the first, and nothing in the second.</p>
        <Examples examples={examplesOf(r)} />
      </Section>
      <Section title="How it knows, and how sure it is">
        <p><Inline text={r.basis.replace(/[^.]$/, '$&.')} /></p>
        <p>
          About {percent(r.precision)} of its findings are expected to be right
          {r.judged ? ': its author’s estimate, brought to what reviewers judged of its findings on public projects.' : ', by its author’s estimate: no finding of it has been judged by a reviewer yet.'}{' '}
          What you accept and reject moves that for your own project.
        </p>
      </Section>
      <Section title="When it is wrong for you">
        <p>
          Accept one place on purpose with a comment on its line, or the line above, that says why. The analysis goes on
          counting it as accepted, and says so when nothing is found there any more.
        </p>
        <Code label="Accept one place">{`${PRODUCT.ignoreMarker} ${r.id} -- the reason`}</Code>
        <p>
          Reject an opportunity as a false positive to say so of all its places, or switch the rule off for every project
          on the dashboard’s <em>Rules</em> page. <Link href="/docs/getting-started#suppress-a-finding">All the ways to leave something out</Link>
        </p>
        <p>
          When it is wrong for others too, <a href={PRODUCT.tell('wrong-rule', { rule: r.id })} target="_blank" rel="noopener noreferrer">tell us</a>: what you show us becomes a case the rule
          is tested on, and you are answered with the release that gets it right.
        </p>
      </Section>
    </DocPage>
  );
}
