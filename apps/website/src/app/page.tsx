import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Change, Facts, Inline, PlaceShown, Printed } from '@/components/Result';
import { Code, Table } from '@/components/DocPage';
import { ANALYZERS, counted, dated, EXAMPLE, JUDGED, MADE, PROJECTS, RULES } from '@/lib/results';
import { pageMetadata } from '@/lib/pages';
import { INSTALL, SITE_URL } from '@/lib/site';

const DESCRIPTION =
  'Recurrsive reads a TypeScript, JavaScript, Python or Go repository and answers with a short ranked list. ' +
  'Each entry shows the code, says why it comes first and how to fix it, and the next analysis says whether the rule still finds it.';

const TITLE = 'What to fix first in your code, and a check that the fix landed';

export const metadata = pageMetadata('/', {
  title: { absolute: `Recurrsive: ${TITLE[0]!.toLowerCase()}${TITLE.slice(1)}` },
  description: DESCRIPTION,
  openGraph: { title: 'Recurrsive', description: DESCRIPTION, type: 'website', url: SITE_URL },
  twitter: { card: 'summary_large_image', title: 'Recurrsive', description: DESCRIPTION },
});

const FIRST = EXAMPLE.opportunities[0]!;
const OPEN = EXAMPLE.opportunities.length;
const LARGEST = PROJECTS.reduce((most, p) => (p.findings > most.findings ? p : most));
const SECONDS = PROJECTS.map((p) => p.seconds).sort((a, b) => a - b);

/** What each analyzer looks for, in the words of the problems it finds. */
const LOOKS_FOR: Readonly<Record<string, string>> = {
  ai: 'Model calls without a timeout or an output cap, answers parsed without a check, retired models, no observability.',
  security: 'Request data followed across functions and files into SQL, a command, evaluated code or an address the server connects to; committed credentials; queries that bypass access control; TLS checks turned off; CI actions that are not pinned.',
  reliability: 'Files that keep needing fixes, outbound HTTP without a timeout, errors swallowed in silence, waits and retries that give up without saying so.',
  performance: 'Independent awaits run one by one, and blocking work a request reaches through the call graph.',
  architecture: 'Complex code that changes often, files that always change together, code one person alone changes, import cycles, functions too complex to change safely, exported code nothing uses.',
  dependency: 'Imports that are not declared, dependencies nothing imports, version drift, no lockfile; installed versions with known vulnerabilities when you ask for the lookup.',
  docs: 'No README, no security policy, environment variables written down nowhere.',
  devex: 'No CI, no tests, CI that never runs the tests.',
  data: 'Destructive schema migrations, copies of an object that drop some of its fields, data that a failed read would erase.',
  ux: 'Images without a text alternative, and click handlers a keyboard cannot reach.',
  'api-contract': 'Write endpoints without validation, a route registered twice, drift from the OpenAPI description.',
};

export default function HomePage() {
  return (
    <>
      <section className="container hero">
        <div className="hero-text">
          <h1>{TITLE}</h1>
          <p>{DESCRIPTION}</p>
          <div className="actions">
            <Link href="/example" className="btn btn-primary">See a real result <ArrowRight size={18} aria-hidden="true" /></Link>
            <Link href="/docs/getting-started" className="btn btn-secondary">Run it on your code</Link>
          </div>
          <p className="small">Free and open source, every feature. It runs on your machine or your servers, and needs no language model.</p>
        </div>
        <article className="opportunity framed" aria-label="An opportunity as Recurrsive shows it">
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
      </section>

      <section className="band band-quiet">
        <div className="container">
          <div className="band-head">
            <h2>From the list to a fix that is checked</h2>
            <p>That same opportunity, all the way. The words are the command line&apos;s own and the change is one that was made: nothing here is drawn for the page.</p>
          </div>
          <ol className="steps">
            <li>
              <div>
                <h3>Ask what to do now</h3>
                <p>One thing, with its code, why it comes first and how to decide it. The rank is a formula with its numbers in it: the severity of what a fix removes, times how sure the rule is, for each hour of work.</p>
              </div>
              <Printed command="recurrsive next">{EXAMPLE.next}</Printed>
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
                <p>What a change introduces, fixes and suppresses, against its base: before a push, on a pull request with the GitHub Action, or between an agent&apos;s edits. The next analysis then records the fix as verified, and reopens it if it comes back.</p>
              </div>
              <Printed command="recurrsive change">{EXAMPLE.fixed.says}</Printed>
            </li>
          </ol>
        </div>
      </section>

      <section className="band">
        <div className="container">
          <div className="band-head">
            <h2>A list you can finish</h2>
            <p>
              One entry for a problem, not one for each line that has it: {counted(LARGEST.findings)} findings in {LARGEST.name} are {LARGEST.opportunities} things to do.
              The same commit always gives the same list, so a decision made on it still stands at the next analysis.
            </p>
          </div>
          <Table
            label="Projects analyzed, with the time it took and what was found"
            head={['Project', 'Language', 'Lines of product code', 'Analyzed in', 'Findings', 'Things to do']}
            rows={PROJECTS.map((p) => [
              <a key="p" href={`${p.repository}/tree/${p.commit}`} target="_blank" rel="noopener noreferrer">{p.name}</a>,
              p.language, counted(p.lines), `${p.seconds} s`, counted(p.findings), counted(p.opportunities),
            ])}
          />
          <p className="small" style={{ marginTop: 'var(--rc-space-4)' }}>
            Public training projects, made with flaws in them on purpose, and Recurrsive itself. Analyzed on {dated(MADE.on)} with one command on a machine with {MADE.cores} cores.
          </p>
        </div>
      </section>

      <section className="band band-quiet">
        <div className="container">
          <div className="band-head">
            <h2>How far to trust it</h2>
          </div>
          <div className="columns">
            <div>
              <h3>Every number shows where it comes from</h3>
              <p>&ldquo;<span className="formula">{FIRST.formula}</span>&rdquo; is why the first one is first. Effort is the rule&apos;s own estimate and says so. Impact is counted only from evidence; without it the entry says &ldquo;not quantified&rdquo; and what is missing.</p>
            </div>
            <div>
              <h3>Precision, as far as it is measured</h3>
              <p>On three public projects the rules had never run on, a separate AI reviewer read 116 findings against the code: 49 of the 75 it could judge were true, and 41 were debatable. Findings of {JUDGED} of the {RULES.length} rules have been judged so far; for the rest, confidence is their author&apos;s estimate.</p>
            </div>
            <div>
              <h3>It says what it could not judge</h3>
              <p>A rule that lacked what it reads is named, never counted as clean, and an analysis that could not read the source cannot pass the gate. No team other than its makers uses it yet. <Link href="/docs/limits">What it does not do yet</Link> is a page of its own.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="band">
        <div className="container">
          <div className="band-head">
            <h2>{RULES.length} rules in {ANALYZERS.length} analyzers</h2>
            <p>They read the code, its git history and the project around it. A linter or a security scanner goes deeper in its own field: this stands beside one, not in its place. <Link href="/docs/rules" style={{ textDecoration: 'underline' }}>Every rule, with how sure it is and why</Link></p>
          </div>
          <Table
            label="What each analyzer looks for"
            head={['Analyzer', 'Rules', 'It looks for']}
            rows={ANALYZERS.map((a) => [<Link key="a" href={`/docs/rules#${a.id}`}>{a.name}</Link>, a.rules.length, LOOKS_FOR[a.id]])}
          />
        </div>
      </section>

      <section className="band band-quiet">
        <div className="container">
          <div className="band-head">
            <h2>Where you work</h2>
            <p>One analysis behind every way in, so a finding means the same thing in each of them.</p>
          </div>
          <div className="columns">
            <div><h3>Command line and CI</h3><p>Seconds on your machine ({SECONDS[0]} to {SECONDS.at(-1)} on the projects above). As a GitHub Action it judges what a pull request does, and code scanning shows the results.</p></div>
            <div><h3>Dashboard</h3><p>What to do now for each project, decisions the whole team shares, by keyboard and several at once, and what became of every fix.</p></div>
            <div><h3>Your coding agent</h3><p>Over MCP an assistant reads the same list, records decisions and checks each edit before it is done.</p></div>
            <div><h3>API</h3><p>Everything the dashboard does, described by OpenAPI, with roles, SAML sign-in, API keys and an audit trail.</p></div>
          </div>
        </div>
      </section>

      <section className="band">
        <div className="container">
          <div className="band-head">
            <h2>Free, with nothing held back</h2>
            <p>Every feature is open source under Apache-2.0: single sign-on and the audit trail too. There is no paid plan, no hosted service and no support contract today; if there is one, its price will be on this page.</p>
            <p>A language model is optional. With your own key it checks findings against the code, plans fixes and writes a brief; it never changes a number. On a project with 12 open opportunities the first reading cost $1.49 and the next, with nothing changed, $0.06 (8 December 2026, Claude Opus 5.5 at list price).</p>
          </div>
          <div className="band-head" style={{ marginBottom: 'var(--rc-space-4)' }}>
            <h2>Run it on your code</h2>
            <p>With Node.js 22, git and pnpm. Your code stays on your machine: <Link href="/docs/your-data" style={{ textDecoration: 'underline' }}>every request it can make, and what turns each on</Link>.</p>
          </div>
          <Code label="Build it, then analyze a repository">{`${INSTALL}\nrecurrsive analyze /path/to/your/repo`}</Code>
          <div className="actions" style={{ marginTop: 'var(--rc-space-6)' }}>
            <Link href="/docs/getting-started" className="btn btn-primary">Get started <ArrowRight size={18} aria-hidden="true" /></Link>
            <a href="https://github.com/DATA-C-OU/Recurrsive" className="btn btn-secondary" target="_blank" rel="noopener noreferrer">Source on GitHub</a>
          </div>
        </div>
      </section>
    </>
  );
}
