import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AboutPage } from '@/components/AboutPage';
import { Band } from '@/components/Band';
import { Table } from '@/components/DocPage';
import { Flow } from '@/components/Figures';
import { Shot } from '@/components/Picture';
import { LEAVES_ONLY_WHEN_TURNED_ON } from '@/lib/data-handling';
import { PROJECTS } from '@/lib/results';
import { pageAt, pageMetadata } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';
import { teamSystems } from '@/lib/team-systems';

export const metadata = pageMetadata('/product');

/** The parts of an opportunity's page, in the order their numbers have on its picture (scripts/screens.mjs). */
const ANATOMY = [
  ['Problem and evidence', 'What the rule found and the code of each place, as it was in the commit analyzed, leading to it on the repository’s host.'],
  ['Recommendation', 'The rule’s fix, written for the person who will make it. With a model configured, steps that name your own code.'],
  ['Effort with its formula', 'Base hours and hours for each place, set by the rule’s author and labeled as an estimate. It has not been compared with real fixes yet.'],
  ['Confidence and its basis', 'The rule’s precision and where it comes from: its author’s estimate, brought to what reviewers judged where any of its findings were, then moved by your team’s accept and reject decisions.'],
  ['Impact, or what is missing', 'Quantified only from evidence, with its formula, assumptions and range. Otherwise “not quantified”, with the data that would quantify it.'],
  ['Validation plan', 'What the next analysis must say for the fix to count (the rule reports 0 occurrences), and the checks to run.'],
  ['Change scope', 'How many places and files the fix touches. This is its size, not a chance of breaking something.'],
];

const LOOP = [
  { title: 'Decide', says: 'Accept, reject with a reason, or archive: one or several at once, by keyboard, and undone until the next analysis. A decision carries over from one analysis to the next.' },
  { title: 'Change', says: `Hand it to your coding agent with everything it needs, work it as an issue in ${teamSystems('or', 'issues')}, which accepting opens, or have a fix written, proven by the rules and opened as a pull request on ${teamSystems('or', 'reviews')} when you press. Nothing about security is opened where anyone can read it. Before the change lands, ${PRODUCT.command} change says what it introduces, fixes and suppresses.` },
  { title: 'Re-analyze', says: 'By itself once the code has moved, on demand, on a schedule, or in CI. The same code always gives the same opportunities, with the same ids.' },
  { title: 'Verify', says: 'Verified when the rule stops reporting it after its code changed or after you took it on, and its issue is closed with that evidence. What comes back is reopened. What disappears with no change to its code is “no longer detected”, never a fix.' },
];

const SURFACES = [
  ['Command line', 'What to do now and why, every opportunity with its code, reports in Markdown, HTML, JSON and SARIF, health, history and search. The gate gives a build its exit code.'],
  ['Your pipeline', 'GitHub Actions, GitLab CI/CD, Azure Pipelines, Bitbucket: what a pull request introduces, each finding beside its line where the host shows it. Older findings do not block it.'],
  ['Dashboard', `Each project on its own pages, starting with what to do now; find anything or do anything from one place (Ctrl K). With a language model of yours, ask in your own words beside any page: it links to what it read, and changes nothing until you press. For the workspace: projects, schedules, rules, issues and pull requests in ${teamSystems('or')}, messages in Slack, Microsoft Teams, Google Chat or Discord, people, single sign-on and the audit trail.`],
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
      <AboutPage page={pageAt('/product')} />
      <section className="container">
        <header className="band-head page-head">
          <h1>A short list of what to do, with the evidence attached</h1>
          <p style={{ fontSize: '1.125rem' }}>
            One opportunity for a problem, however many lines have it: {FEWEST.findings} findings in {FEWEST.name} are {FEWEST.opportunities} opportunities, {MOST.findings} in {MOST.name} are {MOST.opportunities}.
            Each is followed until an analysis says that its rule no longer finds it.
          </p>
          <div className="actions"><Link href="/example" className="btn btn-primary">See a real result <ArrowRight size={18} aria-hidden="true" /></Link></div>
        </header>
        <Shot name="overview" isFirst alt="The dashboard's overview of a project: whether it passes its gate, the one thing to do next with its code and why it comes first, and what waits for a decision." />
      </section>

      <Band
        title="What an opportunity holds"
        says="They stand in the order of the risk a fix removes for each hour of work: the severity of every place it fixes, times the rule&apos;s confidence, divided by the effort. A cheap fix of a serious and certain problem comes first."
      >
        <div className="anatomy">
          <Shot name="opportunity" alt="An opportunity's page: what is wrong with its code, how to fix it, what it rests on, and the decision beside it." />
          <ol className="numbers">
            {ANATOMY.map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}
          </ol>
        </div>
      </Band>

      <Band
        title="From a decision to a verified fix"
        isQuiet
        art="check"
        says="Two analyses are compared only where a rule is the same in both: when a rule changes, what it then finds is not a regression and what it stops finding is not a fix."
      >
        <Flow steps={LOOP} back="What comes back is reopened" />
      </Band>

      <Band
        title="The parts of a system, and what is open in each"
        says="Every folder is a box, joined by a line to what it imports. Lines against the order of the rest, and circles, are named: a place to start when nobody remembers how it hangs together."
      >
        <Shot name="map" alt="The dashboard's map of a project: its folders as boxes, joined by lines where one imports another, each with how much is open in it." />
      </Band>

      <Band
        title="Every way in, one analysis"
        isQuiet
      >
        <Table label="Ways to use it" head={['Where', 'What it gives you']} rows={SURFACES.map(([where, what]) => [<strong key="w">{where}</strong>, what])} />
      </Band>

      <Band
        title="Security and operations"
        says={<>It runs on your servers. <Link href="/docs/your-data" style={{ textDecoration: 'underline' }}>What it sends and what it keeps</Link> is written down, request by request.</>}
      >
        <ul className="checks">{SECURITY.map((item) => <li key={item}>{item}</li>)}</ul>
        <div className="actions" style={{ marginTop: 'var(--rc-space-8)' }}>
          <Link href="/docs/getting-started" className="btn btn-primary">Run it on your code <ArrowRight size={18} aria-hidden="true" /></Link>
        </div>
      </Band>
    </>
  );
}
