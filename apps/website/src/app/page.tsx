import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Change, Facts, Inline, PlaceShown, Printed } from '@/components/Result';
import { AboutPage } from '@/components/AboutPage';
import { Band } from '@/components/Band';
import { Formula, Held, Precision, RuleCount, RuleSeverities, Shares } from '@/components/Figures';
import { Art, Shot } from '@/components/Picture';
import { Code, Table } from '@/components/DocPage';
import { ANALYZERS, counted, dated, EXAMPLE, JUDGED, MADE, PROJECTS, REVIEWED, RULES } from '@/lib/results';
import { pageAt, pageMetadata } from '@/lib/pages';
import { DESCRIPTION, INSTALL, INSTALL_ON_WINDOWS, NAME_AND_PROMISE, PROMISE } from '@/lib/site';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/', {
  title: { absolute: NAME_AND_PROMISE },
  description: DESCRIPTION,
});

const FIRST = EXAMPLE.opportunities[0]!;
const OPEN = EXAMPLE.opportunities.length;
const LARGEST = PROJECTS.reduce((most, p) => (p.findings > most.findings ? p : most));
const LEFT_OUT = EXAMPLE.left_out;
const SECONDS = PROJECTS.map((p) => p.seconds).sort((a, b) => a - b);

/** The whole of it at a glance, in the numbers of the largest project measured. */
const GLANCE = [
  { art: 'read', title: 'It reads', says: `The code, its history and the project around it: ${counted(LARGEST.lines)} lines of ${LARGEST.name} in ${LARGEST.seconds} seconds.` },
  { art: 'rank', title: 'It ranks', says: `${counted(LARGEST.findings)} findings become ${LARGEST.opportunities} things to do, the one that is worth most for an hour of work first.` },
  { art: 'check', title: 'It checks', says: 'After your fix it reads again: verified once its rule no longer finds it, reopened if it comes back.' },
] as const;

/** Every way in, by a line of its own; each has the same analysis behind it. */
const WAYS = [
  { line: `${PRODUCT.command} analyze`, title: 'Command line and CI', says: `Seconds on your machine (${SECONDS[0]} to ${SECONDS.at(-1)} on the projects above). In a pipeline it judges what a pull request does, and says each finding beside its line.` },
  { line: `${PRODUCT.command} open`, title: 'Dashboard', says: 'What to do now for each project, its map, and what became of every fix. On your own computer one command opens it, with no account; on your server, the whole team decides in it.' },
  { line: 'what_next', title: 'Your coding agent', says: 'Over MCP an assistant reads the same list, records decisions and checks each edit before it is done.' },
  { line: 'GET /api/v1/opportunities', title: 'API', says: 'Everything the dashboard does, described by OpenAPI, with roles, SAML sign-in, API keys and an audit trail.' },
];

/** What each analyzer looks for, in the words of the problems it finds. */
const LOOKS_FOR: Readonly<Record<string, string>> = {
  ai: 'Model calls without a timeout or an output cap, answers parsed without a check, retired models, no observability.',
  security: 'Request data followed across functions and files into SQL, a command, evaluated code or an address the server connects to; committed credentials; queries that bypass access control; TLS checks turned off; CI actions that are not pinned.',
  reliability: 'Files that keep needing fixes, fixes that other copies of the code did not get, outbound HTTP without a timeout, errors swallowed in silence, waits and retries that give up without saying so.',
  performance: 'Independent awaits run one by one, and blocking work a request reaches through the call graph.',
  architecture: 'Complex code that changes often, files that always change together, code one person alone changes, import cycles, functions too complex to change safely, the same function written in several files, exported code nothing uses.',
  dependency: 'Imports that are not declared, dependencies nothing imports, version drift, no lockfile; installed versions with known vulnerabilities when you ask for the lookup.',
  docs: 'No README, no security policy, environment variables written down nowhere, settings written down that nothing reads.',
  devex: 'No CI, no tests, CI that never runs the tests.',
  data: 'Destructive schema migrations, copies of an object that drop some of its fields, data that a failed read would erase.',
  ux: 'Images without a text alternative, and click handlers a keyboard cannot reach.',
  'api-contract': 'Write endpoints without validation, a route registered twice, drift from the OpenAPI description.',
};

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
          <p className="small">Free and open source, every feature. It runs on your machine or your servers, needs no language model, and installs with one line <Link href="/docs/getting-started#install">on Windows too</Link>.</p>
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
        title="From the list to a fix that is checked"
        isQuiet
        says="That same opportunity, all the way. The words are the command line&apos;s own and the change is one that was made: nothing here is drawn for the page."
      >
        <ol className="steps">
          <li>
            <div>
              <h3>Ask what to do now</h3>
              <p>One thing, with its code, why it comes first and how to decide it. The rank is a formula with its numbers in it: the severity of what a fix removes, times how sure the rule is, for each hour of work.</p>
            </div>
            <Printed command={`${PRODUCT.command} next`}>{EXAMPLE.next}</Printed>
          </li>
          <li>
            <div>
              <h3>Fix it, or hand it to your coding agent</h3>
              <p>From its page an opportunity opens Claude Code or Cursor with the places, the fix and the closing check filled in; any other agent takes the same text from the clipboard. Nothing is sent until you send it. Over MCP, an agent asks whether each edit helped.</p>
            </div>
            <Change file={EXAMPLE.fixed.file} lines={EXAMPLE.fixed.diff} />
          </li>
          <li>
            <div>
              <h3>Check the change before it lands</h3>
              <p>What a change introduces, fixes and suppresses, against its base: before a push, in a pipeline on a pull request, or between an agent&apos;s edits. The next analysis then records the fix as verified, and reopens it if it comes back.</p>
            </div>
            <Printed command={`${PRODUCT.command} change`}>{EXAMPLE.fixed.says}</Printed>
          </li>
        </ol>
      </Band>

      <Band
        title="A list you can finish"
        says={<>One entry for a problem, not one for each line that has it: {counted(LARGEST.findings)} findings in {LARGEST.name} are {LARGEST.opportunities} things to do. The same commit always gives the same list, so a decision made on it still stands at the next analysis.</>}
      >
        <Held list={LARGEST.holds} />
        <Table
          label="Projects analyzed, with the time it took and what was found"
          head={['Project', 'Language', 'Lines of product code', 'Analyzed in', 'Findings', 'Things to do']}
          rows={PROJECTS.map((p) => [
            <a key="p" href={`${p.repository}/tree/${p.commit}`} target="_blank" rel="noopener noreferrer">{p.name}</a>,
            p.language, counted(p.lines), `${p.seconds} s`, counted(p.findings), counted(p.opportunities),
          ])}
        />
        <p className="small" style={{ marginTop: 'var(--rc-space-4)' }}>
          Public training projects, made with flaws in them on purpose, and {PRODUCT.name} itself. Analyzed on {dated(MADE.on)} with one command on a machine with {MADE.cores} cores.
        </p>
      </Band>

      <Band
        title="How far to trust it"
        isQuiet
      >
        <div className="columns">
          <div>
            <Formula formula={FIRST.formula} />
            <h3>Every number shows where it comes from</h3>
            <p>&ldquo;<span className="formula">{FIRST.formula}</span>&rdquo; is why the first one is first. Effort is the rule&apos;s own estimate and says so. Impact is counted only from evidence; without it the entry says &ldquo;not quantified&rdquo; and what is missing.</p>
          </div>
          <div>
            <Precision />
            <h3>Precision, as far as it is measured</h3>
            <p>On three public projects the rules had never run on, a separate AI reviewer read {REVIEWED.findings} findings against the code: {REVIEWED.held} of the {REVIEWED.held + REVIEWED.wrong} it could judge were true, and {REVIEWED.debatable} were debatable. Findings of {JUDGED} of the {RULES.length} rules have been judged so far; for the rest, confidence is their author&apos;s estimate.</p>
          </div>
          <div>
            <Shares of={[{ n: EXAMPLE.rules, is: 'full', says: 'rules ran on the example' }, { n: LEFT_OUT.length, is: 'empty', says: `left out: ${LEFT_OUT.map((r) => r.reason).join('; ')}` }]} />
            <h3>It says what it could not judge</h3>
            <p>A rule that lacked what it reads is named, never counted as clean, and an analysis that could not read the source cannot pass the gate. No team other than its makers uses it yet. <Link href="/docs/limits">What it does not do yet</Link> is a page of its own.</p>
          </div>
        </div>
      </Band>

      <Band
        title="What it looks for"
        says={<>{RULES.length} rules in {ANALYZERS.length} analyzers read the code, its git history and the project around it. A linter or a security scanner goes deeper in its own field: this stands beside one, not in its place: <Link href="/compare" style={{ textDecoration: 'underline' }}>when to choose another tool</Link>. <Link href="/docs/rules" style={{ textDecoration: 'underline' }}>Every rule, with how sure it is and why</Link></>}
      >
        <Table
          label="What each analyzer looks for"
          head={['Analyzer', 'Rules', 'It looks for']}
          rows={ANALYZERS.map((a) => [<Link key="a" href={`/docs/rules#${a.id}`}>{a.name}</Link>, <RuleCount key="n" rules={a.rules} />, LOOKS_FOR[a.id]])}
        />
        <RuleSeverities />
      </Band>

      <Band
        title="Where you work"
        isQuiet
        says="One analysis behind every way in, so a finding means the same thing in each of them."
      >
        <div className="hub">
          <p className="hub-one">One analysis</p>
          <div className="hub-ways">
            {WAYS.map(({ line, title, says }) => <div key={title}><code>{line}</code><h3>{title}</h3><p>{says}</p></div>)}
          </div>
        </div>
        <Shot name="map" alt="The dashboard's map of a project: its folders as boxes, joined by lines where one imports another, each with how much is open in it." />
      </Band>

      <Band
        id="pricing"
        title="Pricing: free, with nothing held back"
        says="Every feature is open source under the Apache-2.0 license, single sign-on and the audit trail too. There is no paid plan, no hosted service and no support contract today; if there is one, its price will be on this page."
      >
        <p className="prose" style={{ maxWidth: 720 }}>A language model is optional. With your own key it checks findings against the code, plans fixes and writes a brief; it never changes a number. On a project with 12 open opportunities the first reading cost $1.49 and the next, with nothing changed, $0.06 (8 December 2026, Claude Opus 5.5 at list price).</p>
      </Band>

      <Band
        title="Run it on your code"
        isQuiet
        art="yours"
        says={<>One line installs it, for you alone and with everything it needs; one command opens the whole dashboard on your computer, with no account. Your code stays there: <Link href="/docs/your-data" style={{ textDecoration: 'underline' }}>every request it can make, and what turns each on</Link>.</>}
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
