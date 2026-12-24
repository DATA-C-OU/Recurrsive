import type { Metadata } from 'next';
import { SITE_URL } from '@/lib/site';
import {
  ArrowRight,
  BadgeCheck,
  Brain,
  CheckCircle2,
  Code2,
  FileSearch,
  GitBranch,
  Layers,
  ListOrdered,
  Network,
  RefreshCw,
  Server,
  Shield,
  Terminal,
  Workflow,
} from 'lucide-react';

const DESCRIPTION =
  'Recurrsive analyses TypeScript, JavaScript and Python repositories, including how they call language models, ' +
  'and turns what it finds into a ranked list of opportunities, each with evidence, confidence and effort. ' +
  'A later analysis shows whether the same rule still detects the pattern.';

export const metadata: Metadata = {
  title: 'Recurrsive: know what to fix next, and check what a later analysis detects',
  description: DESCRIPTION,
  openGraph: { title: 'Recurrsive', description: DESCRIPTION, type: 'website', url: SITE_URL },
  twitter: { card: 'summary_large_image', title: 'Recurrsive', description: DESCRIPTION },
};

/* Measured, not aspirational: see docs/ROADMAP.md for how each was produced. */
const STATS = [
  { value: '53', label: 'evidence-based rules in 11 analyzers', icon: ListOrdered },
  { value: '0.7 to 10 s', label: 'to analyze 320 to 3,436 files (four repositories, 12 December 2026)', icon: RefreshCw },
  { value: '0', label: 'language-model calls needed for findings, ranking or effort', icon: Brain },
  { value: '49 of 75', label: 'sampled findings an AI reviewer judged true on three public projects the rules had never run on; 41 more were debatable', icon: BadgeCheck },
];

const STEPS = [
  {
    icon: FileSearch,
    title: 'Read the code as it is',
    text: 'Every git-tracked file gets a role (product code, tests, examples, generated, vendored). TypeScript and JavaScript are parsed with the TypeScript compiler, Python and Go with tree-sitter.',
  },
  {
    icon: Network,
    title: 'Build a knowledge graph',
    text: 'Files, modules, functions, classes, endpoints, models and dependencies become a graph with stable IDs, so every run is comparable with the last.',
  },
  {
    icon: Shield,
    title: 'Check it against stated rules',
    text: 'Each rule states how precise its author expects it to be and why; a labeled corpus has measured that for 25 of the 53 so far. Your own decisions recalibrate that confidence: a rejection as a false positive lowers it; accepting or fixing raises it.',
  },
  {
    icon: ListOrdered,
    title: 'Rank what is worth doing',
    text: 'One opportunity per rule, ranked from the severity at each location, confidence and effort, with the formula shown. The ranking reads the code and its history, not your roadmap: it is where to look first, not a decision made for you. Impact is quantified only when evidence exists; otherwise it says what data is missing.',
  },
  {
    icon: CheckCircle2,
    title: 'Verify the outcome',
    text: 'Fix, then analyze again: an opportunity is validated when its rule stops reporting it after the code it was found in changed, or after you accepted it and worked on it. Regressions reopen it; what disappears with no change to its code is not counted as a fix. Validated means the rule no longer finds it: whether the change is a good one is still a review\'s to say.',
  },
];

const ANALYZERS = [
  { name: 'AI systems', rules: 7, examples: 'model calls without a timeout or output cap, JSON parsed without validation, retired models, no observability' },
  { name: 'Security', rules: 12, examples: 'request data followed across functions and files into SQL, a command, evaluated code or an address the server connects to, with the calls it takes; committed credentials, queries that bypass access control, TLS verification off, unpinned CI actions' },
  { name: 'Reliability', rules: 5, examples: 'files that keep needing fixes (from git history), outbound HTTP without a timeout, errors swallowed silently, waits and retries that give up without saying so, pages that call a browser function on the server' },
  { name: 'Performance', rules: 2, examples: 'independent awaits run one by one, blocking work a request reaches through the call graph' },
  { name: 'Architecture', rules: 7, examples: 'hotspots (complex code that changes often, from git history), files that always change together, code only one person changes, import cycles, functions too complex to change safely, oversized modules, exported code nothing uses' },
  { name: 'Dependencies', rules: 5, examples: 'imports not declared, unused runtime dependencies, version drift, no lockfile; installed versions with known vulnerabilities, when you ask for the lookup' },
  { name: 'Documentation', rules: 3, examples: 'no README, no security policy, environment variables nobody documented' },
  { name: 'Delivery', rules: 3, examples: 'no CI, no tests, CI that never runs the tests' },
  { name: 'Data', rules: 3, examples: 'destructive schema migrations; object copies that silently omit fields from their source record; data that a failed read would erase' },
  { name: 'Accessibility', rules: 3, examples: 'images without alt text, click handlers keyboards cannot reach' },
  { name: 'API contracts', rules: 3, examples: 'write endpoints without validation, duplicate routes, drift from the OpenAPI description' },
];

const SURFACES = [
  {
    icon: Terminal,
    title: 'CLI and CI',
    text: 'recurrsive analyze runs locally in seconds (measured above). recurrsive change says what a pull request introduces, fixes and suppresses against its base, and the gate can judge only that; SARIF 2.1.0 output, validated against the OASIS schema, feeds GitHub code scanning.',
  },
  {
    icon: Layers,
    title: 'Dashboard',
    text: 'Opportunities with their evidence, decisions that carry over between runs, the rule catalog, outcomes, scheduled reports, webhooks, and, once a project is tracked, each accepted opportunity worked as an issue in its repository on GitHub.',
  },
  {
    icon: Workflow,
    title: 'MCP server',
    text: 'Gives AI assistants such as Claude Code the same analysis, graph and opportunities, so suggestions start from evidence, and checks what each edit does before it lands.',
  },
  {
    icon: Server,
    title: 'Self-hosted API',
    text: 'REST and WebSocket with a generated OpenAPI description, roles, SAML SSO, revocable sessions, API keys and an audit trail.',
  },
];

const AUDIENCE =
  'For engineering leads and staff engineers of TypeScript, JavaScript and Python teams: sharpest for teams shipping features ' +
  'that call language models, and for teams that work with coding agents. It complements a linter or a security scanner; it does not replace one.';

/** What it costs. Prices of offers that cannot be bought yet are not published (docs/STRATEGY.md). */
const COST = [
  ['Free, every feature', 'The engine, the 53 rules, the CLI and GitHub Action, the MCP server, the API server and the dashboard, SAML SSO and the audit trail included, are Apache-2.0. Nothing is held back for a paid plan.'],
  ['You pay only your model provider', 'Reasoning by a language model is optional and uses your own key. Measured in production on a private repository with 12 open opportunities: $1.49 for an analysis that wrote every explanation, reviewed 23 verdicts against additional repository evidence and wrote the brief; $0.06 for the next one, which reused every reading and reviewed the one verdict left under the limit of 24 per analysis; nothing after that. A re-analysis after new commits pays for what they changed: $0.13 where 1 of 19 explanations had to be rewritten (8 December 2026, Claude Opus 5.5 list price).'],
  ['No paid plan today', 'There is no hosted service and no support contract yet. When there is, its price will be on this page.'],
];

const NOT_YET = [
  'Use by a team other than its makers. It has been run on four repositories, by the people who built it; no outside team has used it yet. Nothing here says what it does for a team\'s delivery, defects or incidents, because that has not been observed.',
  'Precision you can rely on in advance. On three public projects the rules had never been run on, a separate AI reviewer (not a person, and not shown the rules\' code) read a sample of 116 findings against the code: 49 were true, 26 false and 41 debatable, so 49 of the 75 it could judge. On the first corpus it was 39 of 66 when first reviewed; the rules were then corrected on those very findings, and of what they still flag there 39 of 41 are true, which says the corrections held, not what to expect on your code. For 25 of the 53 rules the precision a finding shows is its author\'s estimate brought to what reviewers judged of the rule\'s findings; for the other 28 it is the author\'s estimate alone. What it misses is not measured: of 10 known misses (8 in the first corpus, 2 that Recurrsive had in itself), 3 are still missed.',
  'Effort hours checked against real work. They come from each rule\'s author, and have not been compared with the time fixes took.',
  'Every rule in every language. Go is read as TypeScript, JavaScript and Python are, and 13 of the 38 rules that read code check it so far: request data written into SQL, given to a shell or choosing the address the server connects to, HTTP requests that may wait without end, dropped errors, certificates that are not checked, complex functions, what the git history says of the code, undocumented variables, duplicate routes and drift from an OpenAPI description. Those that read calls to language models do not read Go yet, and an analysis of a Go project says so. Of a Vue, Svelte or Astro component the script is read and the markup is not: the rules that read markup say of each component that they did not judge it. Source in another language (Java, C#, Rust and others) is recognized and not read: every analysis says how many source files the rules that read code did not read, and a project none of whose source was read cannot pass the gate.',
  'The routes of every web framework. Routes are read where they are registered with Express, Fastify, Hono, Koa, Next.js, NestJS, Flask, FastAPI, Django, Nuxt, Astro, Remix, React Router, SvelteKit, SolidStart, Starlette, aiohttp, Tornado, Falcon, net/http, Gin, Echo, chi, Fiber, gorilla/mux and HttpRouter. A project that answers requests with Pyramid is told that the rules about routes did not run on it, and what they found in a project that mixes both is said to be part.',
  'Impact in money or time for most rules: it needs runtime data. Today one is quantified from a production metrics endpoint (the AI spend that model calls without an output cap are part of); every other impact is marked "not quantified", with the data that would quantify it. Per-call LLM usage (Langfuse, Helicone, OpenTelemetry) is not read yet.',
];

function SectionHeading({ badge, title, text }: { badge: string; title: React.ReactNode; text?: string }) {
  return (
    <div style={{ textAlign: 'center', marginBottom: 'var(--space-3xl)', maxWidth: 760, marginInline: 'auto' }}>
      <span className="badge badge-accent" style={{ marginBottom: 'var(--space-md)' }}>{badge}</span>
      <h2>{title}</h2>
      {text && <p style={{ color: 'var(--text-secondary)', marginTop: 'var(--space-md)', lineHeight: 1.7 }}>{text}</p>}
    </div>
  );
}

export default function HomePage() {
  return (
    <>
      {/* ──────────── HERO ──────────── */}
      <section style={{ position: 'relative', overflow: 'hidden', paddingTop: '120px', paddingBottom: '80px' }}>
        <div className="container" style={{ position: 'relative', zIndex: 1 }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', maxWidth: 820, margin: '0 auto' }}>
            <span className="badge badge-accent animate-fade-in" style={{ marginBottom: 'var(--space-lg)' }}>
              <Code2 size={14} />
              Open source · Apache-2.0 · runs on your servers
            </span>
            <h1 className="animate-fade-in stagger-1" style={{ marginBottom: 'var(--space-lg)' }}>
              Know what to fix next, <span className="text-gradient">and check what the next analysis detects</span>
            </h1>
            <p
              className="animate-fade-in stagger-2"
              style={{ fontSize: 'clamp(1.05rem, 2vw, 1.25rem)', color: 'var(--text-secondary)', maxWidth: 680, lineHeight: 1.7, marginBottom: 'var(--space-xl)' }}
            >
              {DESCRIPTION}
            </p>
            <p className="animate-fade-in stagger-2" style={{ color: 'var(--text-secondary)', maxWidth: 680, lineHeight: 1.7, marginBottom: 'var(--space-xl)', marginTop: 'calc(-1 * var(--space-md))' }}>
              {AUDIENCE}
            </p>
            <div className="animate-fade-in stagger-3" style={{ display: 'flex', gap: 'var(--space-md)', flexWrap: 'wrap', justifyContent: 'center' }}>
              <a href="/docs/getting-started" className="btn btn-primary btn-lg">
                Get started <ArrowRight size={18} />
              </a>
              <a href="https://github.com/DATA-C-OU/Recurrsive" className="btn btn-secondary btn-lg" target="_blank" rel="noopener noreferrer">
                <GitBranch size={18} /> Source on GitHub
              </a>
            </div>
            <pre
              className="animate-fade-in stagger-4"
              aria-label="Example command"
              tabIndex={0}
              style={{ marginTop: 'var(--space-2xl)', textAlign: 'left', padding: 'var(--space-md) var(--space-lg)', borderRadius: 12, background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', fontSize: '0.9rem', overflowX: 'auto', maxWidth: '100%' }}
            >
              <code>recurrsive analyze . --format sarif --gate</code>
            </pre>
          </div>
        </div>
      </section>

      {/* ──────────── MEASURED ──────────── */}
      <section className="section-sm">
        <div className="container">
          <div className="divider-gradient" />
          <div className="grid-4" style={{ paddingTop: 'var(--space-3xl)', paddingBottom: 'var(--space-3xl)' }}>
            {STATS.map((stat) => (
              <div key={stat.label} style={{ textAlign: 'center' }}>
                <stat.icon size={24} style={{ color: 'var(--text-accent)', marginBottom: 'var(--space-sm)' }} aria-hidden="true" />
                <div style={{ fontSize: 'clamp(1.8rem, 4vw, 2.6rem)', fontWeight: 800, letterSpacing: '-0.03em' }}>
                  <span className="text-gradient">{stat.value}</span>
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>{stat.label}</div>
              </div>
            ))}
          </div>
          <div className="divider-gradient" />
        </div>
      </section>

      {/* ──────────── HOW IT WORKS ──────────── */}
      <section className="section">
        <div className="container">
          <SectionHeading
            badge="How it works"
            title={<>From code to a <span className="text-gradient">verified outcome</span></>}
            text="The same commit always gives the same findings, ranking and IDs, so decisions carry over from one analysis to the next. The one exception is the optional lookup of known vulnerabilities, which asks a database that changes."
          />
          <div className="grid-3">
            {STEPS.map((step, i) => (
              <div key={step.title} className="glass-card" style={{ padding: 'var(--space-xl)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)', marginBottom: 'var(--space-md)' }}>
                  <step.icon size={22} style={{ color: 'var(--text-accent)' }} aria-hidden="true" />
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Step {i + 1}</span>
                </div>
                <h3 style={{ marginBottom: 'var(--space-sm)' }}>{step.title}</h3>
                <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7 }}>{step.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ──────────── WHAT IT CHECKS ──────────── */}
      <section className="section" style={{ background: 'var(--bg-secondary)' }}>
        <div className="container">
          <SectionHeading
            badge="What it checks"
            title={<>53 rules, each with its <span className="text-gradient">precision and basis</span></>}
            text="The full catalog, with each rule's rationale, fix and effort model, is part of the product. Rules can be switched off per deployment."
          />
          <div className="grid-3">
            {ANALYZERS.map((a) => (
              <div key={a.name} className="glass-card" style={{ padding: 'var(--space-lg)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 'var(--space-sm)' }}>
                  <h3 style={{ fontSize: '1.05rem' }}>{a.name}</h3>
                  <span className="badge">{a.rules} {a.rules === 1 ? 'rule' : 'rules'}</span>
                </div>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', lineHeight: 1.6 }}>{a.examples}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ──────────── TRUST ──────────── */}
      <section className="section">
        <div className="container">
          <SectionHeading badge="Built to be trusted" title={<>Every number says <span className="text-gradient">where it comes from</span></>} />
          <div className="grid-2">
            {[
              ['Confidence you can check', 'Every finding carries the rule’s precision and says where it comes from: its author’s estimate, brought to what reviewers judged of the rule’s findings where any were judged, then adjusted by your team’s own accept and reject decisions. The limits below say how far that goes.'],
              ['Effort with its formula', 'Hours come from a per-rule model (base + per occurrence) set by the rule’s author, shown next to the estimate and labeled as an estimate. They are a starting point for your own, not a measurement.'],
              ['Impact only from evidence', 'When there is no data to measure an effect, the opportunity says “not quantified” and names the data that would quantify it.'],
              ['A model that reads, never invents', 'With a key configured, a language model checks each finding against the code, says what each priority and effort mean in your project, and writes a brief of where to start. It changes no number; any answer with a figure not in the evidence is rejected.'],
            ].map(([title, text]) => (
              <div key={title} className="glass-card" style={{ padding: 'var(--space-xl)' }}>
                <h3 style={{ marginBottom: 'var(--space-sm)' }}>{title}</h3>
                <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7 }}>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ──────────── WHERE IT FITS ──────────── */}
      <section className="section" style={{ background: 'var(--bg-secondary)' }}>
        <div className="container">
          <SectionHeading badge="Where it fits" title={<>One analysis, <span className="text-gradient">every surface</span></>} text="The CLI, the server and the MCP server run the same pipeline, so a finding means the same thing everywhere." />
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

      {/* ──────────── NOT YET ──────────── */}
      <section className="section">
        <div className="container" style={{ maxWidth: 820 }}>
          <SectionHeading badge="Honest limits" title="What it does not do yet" />
          <ul style={{ display: 'grid', gap: 'var(--space-md)', color: 'var(--text-secondary)', lineHeight: 1.7, paddingLeft: '1.2rem' }}>
            {NOT_YET.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      </section>

      {/* ──────────── WHAT IT COSTS ──────────── */}
      <section className="section">
        <div className="container">
          <SectionHeading badge="What it costs" title={<>Open source, <span className="text-gradient">with nothing held back</span></>} />
          <div className="grid-3">
            {COST.map(([title, text]) => (
              <div key={title} className="glass-card" style={{ padding: 'var(--space-xl)' }}>
                <h3 style={{ marginBottom: 'var(--space-sm)' }}>{title}</h3>
                <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7 }}>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ──────────── CTA ──────────── */}
      <section className="section" style={{ background: 'var(--bg-secondary)' }}>
        <div className="container" style={{ textAlign: 'center', maxWidth: 720 }}>
          <h2 style={{ marginBottom: 'var(--space-md)' }}>Try it on your own repository</h2>
          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7, marginBottom: 'var(--space-xl)' }}>
            Install, run one command, and read the ranked list. Nothing leaves your machine unless you configure a language model, point it at your deployment's metrics, or ask for the lookup of known vulnerabilities (the names and versions in your lockfiles, to osv.dev).
          </p>
          <a href="/docs/getting-started" className="btn btn-primary btn-lg">
            Read the getting-started guide <ArrowRight size={18} />
          </a>
        </div>
      </section>
    </>
  );
}
