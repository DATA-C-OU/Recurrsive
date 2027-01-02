import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Change, Facts, Inline, PlaceShown, Printed } from '@/components/Result';
import { AboutPage } from '@/components/AboutPage';
import { Band } from '@/components/Band';
import { Formula, Held, Precision, RuleCount, RuleSeverities, Shares } from '@/components/Figures';
import { Art, Shot } from '@/components/Picture';
import { Code, Table } from '@/components/DocPage';
import { ANALYZERS, counted, dated, EXAMPLE, inWords, JUDGED, MADE, PROJECTS, REVIEWED, RULES } from '@/lib/results';
import { pageAt, pageMetadata } from '@/lib/pages';
import { DESCRIPTION, INSTALL, INSTALL_ON_WINDOWS, NAME_AND_PROMISE, PROMISE } from '@/lib/site';
import { LOOKS_FOR } from '@/lib/looks-for';
import { PRODUCT } from '@/lib/product';
import { teamSystems } from '@/lib/team-systems';

export const metadata = pageMetadata('/', {
  title: { absolute: NAME_AND_PROMISE },
  description: DESCRIPTION,
});

const FIRST = EXAMPLE.opportunities[0]!;
const OPEN = EXAMPLE.opportunities.length;
const LARGEST = PROJECTS.reduce((most, p) => (p.findings > most.findings ? p : most));
const LEFT_OUT = EXAMPLE.left_out;

/** The whole of it at a glance, in the numbers of the largest project measured. */
const GLANCE = [
  { art: 'read', title: 'It reads', says: `The code, its history and the project around it: ${counted(LARGEST.lines)} lines of ${LARGEST.name} in ${LARGEST.seconds} seconds.` },
  { art: 'rank', title: 'It ranks', says: `${counted(LARGEST.findings)} findings become ${LARGEST.opportunities} things to do, the one that is worth most for an hour of work first.` },
  { art: 'check', title: 'It checks', says: 'After your fix it reads again: verified once its rule no longer finds it, reopened if it comes back.' },
] as const;

/** Every way in, by a line of its own; each has the same analysis behind it. */
const WAYS = [
  { line: `${PRODUCT.command} analyze`, title: 'Command line and CI', says: 'Seconds on your machine. In a pipeline, each finding stands beside its line.' },
  { line: `${PRODUCT.command} open`, title: 'Dashboard', says: 'On your own computer with no account, or on a server for the whole team.' },
  { line: 'what_next', title: 'Your coding agent', says: 'Reads the same list over MCP, and checks each edit before it is done.' },
  { line: 'GET /api/v1/opportunities', title: 'API', says: 'All of it, described by OpenAPI, with roles, single sign-on and an audit trail.' },
];

export default function HomePage() {
  return (
    <>
      <AboutPage page={pageAt('/')} />
      <section className="container hero">
        <div className="hero-text">
          <h1>{PROMISE}</h1>
          <p>{DESCRIPTION}</p>
          <div className="actions">
            <Link href="/example" className="btn btn-primary">See a real result <ArrowRight size={18} aria-hidden="true" /></Link>
            <Link href="/docs/getting-started" className="btn btn-secondary">Run it on your code</Link>
          </div>
          <Code label="Install it, on Linux or macOS">{INSTALL}</Code>
          <p className="small">Free and open source, every feature. No account and no language model needed. <Link href="/docs/getting-started#install">On Windows too</Link>.</p>
        </div>
        <div className="hero-show">
          <Art name="deep" isFirst />
          <article className="opportunity framed" aria-label={`An opportunity as ${PRODUCT.name} shows it`}>
            <h2>{FIRST.title}</h2>
            <Facts o={FIRST} of={OPEN} />
            <p><Inline text={FIRST.cases[0]!.statement} /></p>
            <PlaceShown place={FIRST.cases[0]!.places[0]!} />
            <div>
              <h3 style={{ fontSize: '0.95rem' }}>How to fix it</h3>
              <p><Inline text={FIRST.fix} /></p>
            </div>
            <p className="small">
              Found in <a href={EXAMPLE.project.repository} target="_blank" rel="noopener noreferrer">{EXAMPLE.project.name}</a>, {EXAMPLE.project.what}, on {dated(MADE.on)}. <Link href="/example">All {OPEN} of them</Link>
            </p>
          </article>
        </div>
      </section>

      <section className="container" aria-label="At a glance">
        <ol className="glance">
          {GLANCE.map(({ art, title, says }) => (
            <li key={title}><Art name={art} /><h2>{title}</h2><p>{says}</p></li>
          ))}
        </ol>
      </section>

      <Band
        title="One analysis, wherever you work"
        isQuiet
        says={`What you accept becomes an issue where your team already works: in ${teamSystems('or', 'issues')}.`}
      >
        <Shot name="overview" alt="The dashboard's overview of a project: whether it passes its gate, the one thing to do next with its code and why it comes first, and what waits for a decision." />
        <div className="ways">
          {WAYS.map(({ line, title, says }) => <div key={title}><code>{line}</code><h3>{title}</h3><p>{says}</p></div>)}
        </div>
      </Band>

      <Band title="From a fix to its check">
        <ol className="steps">
          <li>
            <div>
              <h3>Fix it, or hand it to your agent</h3>
              <p>An opportunity opens in Claude Code or Cursor with its places, the fix and the closing check filled in. Nothing is sent until you send it.</p>
            </div>
            <Change file={EXAMPLE.fixed.file} lines={EXAMPLE.fixed.diff} />
          </li>
          <li>
            <div>
              <h3>See it checked before it lands</h3>
              <p>The same rules say what a change fixes and what it introduces: in your terminal, or on the pull request.</p>
            </div>
            <Printed command={`${PRODUCT.command} change`}>{EXAMPLE.fixed.says}</Printed>
          </li>
        </ol>
      </Band>

      <Band
        title="A list you can finish"
        isQuiet
        says={<>One entry for a problem, not one for each line that has it: {counted(LARGEST.findings)} findings in {LARGEST.name} are {LARGEST.opportunities} things to do.</>}
      >
        <Held list={LARGEST.holds} />
        <Table
          label="Projects analyzed, with the time it took and what was found"
          head={['Project', 'Time', 'Findings', 'To do']}
          rows={PROJECTS.map((p) => [
            <span key="p"><a href={`${p.repository}/tree/${p.commit}`} target="_blank" rel="noopener noreferrer">{p.name}</a><small>{p.language}, {counted(p.lines)} lines</small></span>,
            `${p.seconds} s`, counted(p.findings), counted(p.opportunities),
          ])}
        />
        <p className="small" style={{ marginTop: 'var(--rc-space-4)' }}>
          Public projects made to teach, with flaws in them on purpose, and {PRODUCT.name} itself. {dated(MADE.on)}, one command, {MADE.cores} cores.
        </p>
      </Band>

      <Band title="How far to trust it">
        <div className="columns">
          <div>
            <Formula formula={FIRST.formula} />
            <h3>Every number shows where it comes from</h3>
            <p>Effort is the rule&apos;s own estimate, and says so. Where nothing shows an impact, it says &ldquo;not quantified&rdquo;.</p>
          </div>
          <div>
            <Precision />
            <h3>Precision is measured, and said</h3>
            <p>A separate AI reviewer read {REVIEWED.findings} findings on {inWords(REVIEWED.projects)} public projects the rules had never run on. Of the false ones, {REVIEWED.corrected} are no longer reported. Findings of {JUDGED} of the {RULES.length} rules have been judged so far.</p>
          </div>
          <div>
            <Shares of={[{ n: EXAMPLE.rules, is: 'full', says: 'rules ran on the example' }, { n: LEFT_OUT.length, is: 'empty', says: `left out: ${LEFT_OUT.map((r) => r.reason).join('; ')}` }]} />
            <h3>It says what it could not judge</h3>
            <p>A rule that lacked what it reads is named, never counted as clean. No team other than its makers uses it yet: <Link href="/docs/limits">what it does not do yet</Link>.</p>
          </div>
        </div>
      </Band>

      <Band
        title="What it looks for"
        isQuiet
        says={<>{RULES.length} rules in {ANALYZERS.length} areas, <Link href="/docs/rules" style={{ textDecoration: 'underline' }}>each with an example</Link>. A linter or a security scanner goes deeper in its own field: <Link href="/compare" style={{ textDecoration: 'underline' }}>when to choose another tool</Link>.</>}
      >
        <ul className="areas" aria-label="What each analyzer looks for">
          {ANALYZERS.map((a) => (
            <li key={a.id}><h3><Link href={`/docs/rules#${a.id}`}>{a.name}</Link></h3><RuleCount rules={a.rules} /><p>{LOOKS_FOR[a.id]?.short}</p></li>
          ))}
        </ul>
        <RuleSeverities />
      </Band>

      <Band
        id="pricing"
        title="Pricing: free, with nothing held back"
        says="Every feature is open source under the Apache-2.0 license, single sign-on and the audit trail too. There is no paid plan, no hosted service and no support contract today; if there is one, its price will be on this page."
      >
        <p className="prose" style={{ maxWidth: 720 }}>A language model is optional, with your own key. Reading a project with 12 open opportunities cost $1.49 the first time and $0.06 the next, with nothing changed (8 December 2026, Claude Opus 5.5 at list price).</p>
      </Band>

      <Band
        title="Run it on your code"
        isQuiet
        art="yours"
        says={<>One line installs it, for you alone. Your code stays on your computer: <Link href="/docs/your-data" style={{ textDecoration: 'underline' }}>every request it can make, and what turns each on</Link>.</>}
      >
        <div className="both">
          <Code label="Linux and macOS">{INSTALL}</Code>
          <Code label="Windows, in PowerShell">{INSTALL_ON_WINDOWS}</Code>
        </div>
        <div style={{ marginTop: 'var(--rc-space-5)' }}>
          <Code label="Then, in a repository of yours">{`${PRODUCT.command} open`}</Code>
        </div>
        <div className="actions" style={{ marginTop: 'var(--rc-space-6)' }}>
          <Link href="/docs/getting-started" className="btn btn-primary">Get started <ArrowRight size={18} aria-hidden="true" /></Link>
          <a href={PRODUCT.source} className="btn btn-secondary" target="_blank" rel="noopener noreferrer">Source on GitHub</a>
        </div>
      </Band>
    </>
  );
}
