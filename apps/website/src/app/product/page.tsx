import type { Metadata } from 'next';
import { ArrowRight, CheckCircle2, ClipboardList, Gauge, Lock, RefreshCw, Scale, Server, Terminal, Workflow, Layers } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Product',
  description:
    'What Recurrsive gives you: ranked opportunities with evidence, stated confidence and effort, a decision and outcome loop that checks what a later analysis detects, and the same analysis in the CLI, CI, dashboard, API and MCP.',
};

const ANATOMY = [
  ['Problem and evidence', 'What the rule found, where (file and line), and how many occurrences across how many files.'],
  ['Recommendation', 'The rule’s fix, written for the person who will make it. With a model configured, steps that name your own code.'],
  ['Confidence and its basis', 'The rule’s precision and where it comes from (its author’s estimate, brought to what reviewers judged where any of its findings were), adjusted by your team’s accept and reject decisions.'],
  ['Effort with its formula', 'Base hours plus hours per occurrence, set by the rule’s author and labeled as an estimate, with a t-shirt size. Not compared with real fixes yet.'],
  ['Impact, or what is missing', 'Quantified only from evidence (formula, assumptions, range); otherwise “not quantified” with the data that would quantify it.'],
  ['Change scope', 'How many locations and files a proposed change touches; this describes scope, not a measured probability of introducing defects.'],
  ['Validation plan', 'The re-analysis result that counts as the fix (the rule reports 0 occurrences) and the checks to run.'],
];

const LOOP = [
  { icon: ClipboardList, title: 'Decide', text: 'Accept, reject (with a reason) or archive. Decisions persist and carry over to the next analysis.' },
  { icon: Workflow, title: 'Change', text: 'Move it to in progress and implemented as the work happens, in the repository’s GitHub issues when its project is tracked there (accepted opens the issue; a security finding is never opened on a public repository). Before it lands, recurrsive change says what the change introduces, fixes and suppresses; webhooks and Slack announce what matters.' },
  { icon: RefreshCw, title: 'Re-analyze', text: 'On demand from the dashboard or API, on every push to the branch each project tracks (signed GitHub webhook), on a schedule, or in CI with the CLI. The same code always gives the same opportunity IDs.' },
  { icon: CheckCircle2, title: 'Verify', text: 'Validated when the rule stops reporting it after the code it was found in changed, or after it was accepted, and its issue closed with that evidence; partial progress is recorded; a validated fix that comes back reopens as a regression, and its issue with it.' },
];

const SURFACES = [
  { icon: Terminal, title: 'CLI', text: 'analyze, opportunities, report (Markdown, HTML, JSON, SARIF), health, timeline, search and server commands. analyze --gate fails a build when an open opportunity reaches the project\'s threshold; recurrsive gate gives the verdict; recurrsive change judges a change against its base.' },
  { icon: Layers, title: 'Dashboard', text: 'Each project on its own pages: overview, opportunities and decisions, findings, health, history, system map, production and reports, with whether it passes its gate. For the workspace: projects, schedules, rules, issue tracking, webhooks, Slack, users, SSO and the audit trail.' },
  { icon: Workflow, title: 'MCP server', text: 'Analysis, graph queries, findings and opportunities for AI assistants, over stdio; check_change after each edit, and the fix_opportunity prompt that guides an agent through an edit-and-check loop with check_change, showing whether the gate passes or what remains; with an API key, the server’s projects, timeline, reports and webhooks too.' },
  { icon: Server, title: 'API', text: 'REST and WebSocket; the OpenAPI description is generated from the routes the server registers, with each operation’s required role.' },
];

const SECURITY = [
  'Deny-by-default access with admin, analyst and viewer roles',
  'SAML single sign-on, revocable sessions with a fixed lifetime, API keys',
  'Refuses to start in production with weak secrets; no built-in accounts',
  'Outbound requests limited to public addresses, checked at connect time',
  'Audit trail of every API call, with tokens redacted',
  'Self-hosted: your code and results stay on your infrastructure. Two things leave it, each only if you turn it on: excerpts of code to the model provider you configure, and the names and versions of installed packages to osv.dev',
];

export default function ProductPage() {
  return (
    <>
      <section style={{ paddingTop: '140px', paddingBottom: 'var(--space-3xl)' }}>
        <div className="container" style={{ textAlign: 'center', maxWidth: 820 }}>
          <span className="badge badge-accent" style={{ marginBottom: 'var(--space-md)' }}>
            <Gauge size={14} /> Product
          </span>
          <h1 style={{ marginBottom: 'var(--space-lg)' }}>
            A short list of what to do, <span className="text-gradient">with the evidence attached</span>
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '1.15rem', lineHeight: 1.7 }}>
            Recurrsive turns a repository&apos;s findings into one ranked opportunity per rule instead of a list of warnings: on the four
            repositories it has been run on, 23 to 539 findings became 3 to 20 opportunities. It closes the loop by checking, on the next
            analysis, whether the rule that found each one still does.
          </p>
        </div>
      </section>

      <section className="section" style={{ background: 'var(--bg-secondary)' }}>
        <div className="container">
          <h2 style={{ textAlign: 'center', marginBottom: 'var(--space-3xl)' }}>
            Anatomy of an <span className="text-gradient">opportunity</span>
          </h2>
          <div className="grid-2">
            {ANATOMY.map(([title, text]) => (
              <div key={title} className="glass-card" style={{ padding: 'var(--space-lg)' }}>
                <h3 style={{ fontSize: '1.05rem', marginBottom: 'var(--space-sm)' }}>{title}</h3>
                <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7 }}>{text}</p>
              </div>
            ))}
          </div>
          <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginTop: 'var(--space-xl)', maxWidth: 760, marginInline: 'auto' }}>
            Opportunities are ranked by the risk a fix removes per hour of work: the severity of each location it fixes ×
            the rule&apos;s confidence ÷ the effort, so a cheap fix of a serious, certain problem comes first.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <h2 style={{ textAlign: 'center', marginBottom: 'var(--space-3xl)' }}>
            The outcome <span className="text-gradient">loop</span>
          </h2>
          <div className="grid-4">
            {LOOP.map((s) => (
              <div key={s.title} className="glass-card" style={{ padding: 'var(--space-lg)' }}>
                <s.icon size={22} style={{ color: 'var(--text-accent)', marginBottom: 'var(--space-sm)' }} aria-hidden="true" />
                <h3 style={{ fontSize: '1.05rem', marginBottom: 'var(--space-sm)' }}>{s.title}</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', lineHeight: 1.6 }}>{s.text}</p>
              </div>
            ))}
          </div>
          <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginTop: 'var(--space-xl)', maxWidth: 760, marginInline: 'auto' }}>
            An opportunity that stops being reported with no change to the code it was found in, and that nobody
            had accepted, is archived as “no longer detected”, never counted as a fix: something else made the rule
            stop, and for a rule that counts commits in a window of the history, time alone does. Two
            analyses compare as before and after only where the rule is the same in both: when a rule changes
            what it detects, what it then finds is not a regression, and what it stops finding is not a fix.
          </p>
        </div>
      </section>

      <section className="section" style={{ background: 'var(--bg-secondary)' }}>
        <div className="container">
          <h2 style={{ textAlign: 'center', marginBottom: 'var(--space-3xl)' }}>
            One pipeline, <span className="text-gradient">every surface</span>
          </h2>
          <div className="grid-4">
            {SURFACES.map((s) => (
              <div key={s.title} className="glass-card" style={{ padding: 'var(--space-lg)' }}>
                <s.icon size={22} style={{ color: 'var(--text-accent)', marginBottom: 'var(--space-sm)' }} aria-hidden="true" />
                <h3 style={{ fontSize: '1.05rem', marginBottom: 'var(--space-sm)' }}>{s.title}</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', lineHeight: 1.6 }}>{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container" style={{ maxWidth: 900 }}>
          <h2 style={{ textAlign: 'center', marginBottom: 'var(--space-2xl)' }}>
            <Lock size={26} style={{ verticalAlign: '-3px', marginRight: 8 }} aria-hidden="true" />
            Security and operations
          </h2>
          <div className="grid-2">
            {SECURITY.map((item) => (
              <div key={item} style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'flex-start', color: 'var(--text-secondary)' }}>
                <Scale size={18} style={{ color: 'var(--text-accent)', flexShrink: 0, marginTop: 3 }} aria-hidden="true" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" style={{ background: 'var(--bg-secondary)' }}>
        <div className="container" style={{ textAlign: 'center', maxWidth: 720 }}>
          <h2 style={{ marginBottom: 'var(--space-md)' }}>See it on your code</h2>
          <a href="/docs/getting-started" className="btn btn-primary btn-lg">
            Get started <ArrowRight size={18} />
          </a>
        </div>
      </section>
    </>
  );
}
