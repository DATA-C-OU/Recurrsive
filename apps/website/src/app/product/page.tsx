import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Table } from '@/components/DocPage';
import { LEAVES_ONLY_WHEN_TURNED_ON } from '@/lib/data-handling';
import { PROJECTS } from '@/lib/results';

export const metadata: Metadata = {
  title: 'Product',
  description:
    'What Recurrsive gives you: ranked opportunities with evidence, stated confidence and effort, a decision and outcome loop that checks what a later analysis detects, and the same analysis in the CLI, CI, dashboard, API and MCP.',
};

const ANATOMY = [
  ['Problem and evidence', 'What the rule found and the code of each place, as it was in the commit analyzed, leading to it on the repository’s host.'],
  ['Recommendation', 'The rule’s fix, written for the person who will make it. With a model configured, steps that name your own code.'],
  ['Confidence and its basis', 'The rule’s precision and where it comes from: its author’s estimate, brought to what reviewers judged where any of its findings were, then moved by your team’s accept and reject decisions.'],
  ['Effort with its formula', 'Base hours and hours for each place, set by the rule’s author and labeled as an estimate. It has not been compared with real fixes yet.'],
  ['Impact, or what is missing', 'Quantified only from evidence, with its formula, assumptions and range. Otherwise “not quantified”, with the data that would quantify it.'],
  ['Change scope', 'How many places and files the fix touches. This is its size, not a chance of breaking something.'],
  ['Validation plan', 'What the next analysis must say for the fix to count (the rule reports 0 occurrences), and the checks to run.'],
];

const LOOP = [
  ['Decide', 'Accept, reject with a reason, or archive: one or several at once, by keyboard, and undone until the next analysis. A decision carries over from one analysis to the next.'],
  ['Change', 'Hand it to your coding agent with everything it needs, or work it as an issue in the repository on GitHub, which accepting opens. A security finding is never opened on a public repository. Before the change lands, recurrsive change says what it introduces, fixes and suppresses.'],
  ['Re-analyze', 'On demand, on every push to the branch a project tracks, on a schedule, or in CI. The same code always gives the same opportunities, with the same ids.'],
  ['Verify', 'Verified when the rule stops reporting it after its code changed or after you took it on, and its issue is closed with that evidence. What comes back is reopened. What disappears with no change to its code is “no longer detected”, never a fix.'],
];

const SURFACES = [
  ['Command line', 'What to do now and why, every opportunity with its code, reports in Markdown, HTML, JSON and SARIF, health, history and search. The gate gives a build its exit code.'],
  ['GitHub Action', 'Judges what a pull request does against its base: older findings do not block it. Code scanning shows the results in the diff.'],
  ['Dashboard', 'Each project on its own pages, starting with what to do now; find anything or do anything from one place (Ctrl K). For the workspace: projects, schedules, rules, issue tracking, webhooks, Slack, people, single sign-on and the audit trail.'],
  ['Coding agents, over MCP', 'The analysis, the graph and the decisions for an assistant, a check after each edit, and a prompt that takes an agent through a fix until its check passes.'],
  ['API', 'REST and WebSocket. The OpenAPI description is generated from the routes the server registers, with the role each needs.'],
];

const SECURITY = [
  'Nobody has access until a role gives it: admin, analyst or viewer',
  'SAML single sign-on, sessions that end and can be revoked, API keys',
  'It refuses to start in production with weak secrets, and has no built-in account',
  'Outbound requests go to public addresses only, checked as they connect',
  'An audit trail of every API call, without tokens',
  LEAVES_ONLY_WHEN_TURNED_ON,
];

/** "8 findings became 5 opportunities" of the smallest project measured, and of the one with the most findings. */
const BY_FINDINGS = PROJECTS.toSorted((a, b) => a.findings - b.findings);
const [FEWEST, MOST] = [BY_FINDINGS[0]!, BY_FINDINGS.at(-1)!];

export default function ProductPage() {
  return (
    <>
      <section className="container">
        <header className="band-head" style={{ margin: 'var(--rc-space-16) 0 var(--rc-space-8)', maxWidth: 820 }}>
          <h1 style={{ fontSize: 'clamp(2rem, 4vw, 2.9rem)' }}>A short list of what to do, with the evidence attached</h1>
          <p style={{ fontSize: '1.125rem' }}>
            One opportunity for a problem, however many lines have it: {FEWEST.findings} findings in {FEWEST.name} are {FEWEST.opportunities} opportunities, {MOST.findings} in {MOST.name} are {MOST.opportunities}.
            Each is followed until an analysis says that its rule no longer finds it.
          </p>
          <div className="actions"><Link href="/example" className="btn btn-primary">See a real result <ArrowRight size={18} aria-hidden="true" /></Link></div>
        </header>
        <figure className="shot">
          {/* The product as it is, taken by scripts/screens.mjs; the one of the theme the page is drawn in */}
          <img src="/product/overview-light.webp" className="only-light" width={1440} height={900} alt="The dashboard's overview of a project: whether it passes its gate, the one thing to do next with its code and why it comes first, and what waits for a decision." />
          <img src="/product/overview-dark.webp" className="only-dark" width={1440} height={900} loading="lazy" alt="The dashboard's overview of a project, in its dark theme." />
        </figure>
      </section>

      <section className="band">
        <div className="container">
          <div className="band-head">
            <h2>What an opportunity holds</h2>
            <p>They stand in the order of the risk a fix removes for each hour of work: the severity of every place it fixes, times the rule&apos;s confidence, divided by the effort. A cheap fix of a serious and certain problem comes first.</p>
          </div>
          <div className="columns">
            {ANATOMY.map(([title, text]) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}
          </div>
        </div>
      </section>

      <section className="band band-quiet">
        <div className="container">
          <div className="band-head">
            <h2>From a decision to a verified fix</h2>
            <p>Two analyses are compared only where a rule is the same in both: when a rule changes, what it then finds is not a regression and what it stops finding is not a fix.</p>
          </div>
          <div className="columns">
            {LOOP.map(([title, text]) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}
          </div>
        </div>
      </section>

      <section className="band">
        <div className="container">
          <div className="band-head"><h2>Every way in, one analysis</h2></div>
          <Table label="Ways to use it" head={['Where', 'What it gives you']} rows={SURFACES.map(([where, what]) => [<strong key="w">{where}</strong>, what])} />
        </div>
      </section>

      <section className="band band-quiet">
        <div className="container">
          <div className="band-head">
            <h2>Security and operations</h2>
            <p>It runs on your servers. <Link href="/docs/your-data" style={{ textDecoration: 'underline' }}>What it sends and what it keeps</Link> is written down, request by request.</p>
          </div>
          <ul className="checks">{SECURITY.map((item) => <li key={item}>{item}</li>)}</ul>
          <div className="actions" style={{ marginTop: 'var(--rc-space-8)' }}>
            <Link href="/docs/getting-started" className="btn btn-primary">Run it on your code <ArrowRight size={18} aria-hidden="true" /></Link>
          </div>
        </div>
      </section>
    </>
  );
}
