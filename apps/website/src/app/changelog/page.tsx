import {
  History,
  Tag,
  Rocket,
  Server,
  Shield,
  Database,
  Code,
  Globe,
} from 'lucide-react';
import { pageMetadata } from '@/lib/pages';

export const metadata = pageMetadata('/changelog');

const releases = [
  {
    version: 'Unreleased',
    date: 'November–December 2026',
    title: 'Rebuilt on evidence',
    icon: Shield,
    color: 'var(--rc-brand)',
    latest: false,
    changes: [
      'One deterministic pipeline (TypeScript compiler and tree-sitter extraction, SQLite knowledge graph) used by the CLI, server and MCP',
      'TypeScript, JavaScript, Python and Go are read, and each rule says which of them it checks; code in any other language is named as not read, never passed over, and a project of which nothing was read cannot pass its gate',
      '53 rules in 11 analyzers, each stating its detection precision and basis; confidence recalibrated by your decisions',
      'Typed object copies that omit fields from their same-type source are now detected when local type and source evidence is complete',
      'A rule for waits and retries that give up without saying so: a loop bounded by a count of tries that sleeps and can stop early, after which the code goes on as if what it waited for had happened (in product code and in tests)',
      'Opportunities with effort formulas and impact quantified only from evidence ("not quantified" otherwise)',
      'Outcome loop: decisions carry over; tracked fixes verified by re-analysis; regressions reopened; disappearances not counted as fixes',
      'SARIF 2.1.0 validated against the OASIS schema',
      'One gate on every surface: an open opportunity at or above the project\'s threshold fails it (high by default), a verified fix or a recorded decision clears it; analyze --gate and recurrsive gate exit with it, the Overview, the API and MCP say the same, and a repository keeps its own thresholds in its configuration',
      'Server: deny-by-default roles, SAML SSO, revocable sessions, setup token, SSRF protection, signed and retried webhooks, scheduled reports (each of one project, deleted with it)',
      'Several repositories per server, each with its own results, decisions, outcomes and history',
      'Dashboard in two levels: the workspace (projects, schedules, rules, integrations, people) and each project on its own pages (/projects/<name>/…), with a breadcrumb that switches to the same page of another project',
      'Private repositories by URL with per-host read-only tokens, encrypted and scoped to their host',
      'Re-analysis without a person: on every push to the branch a project tracks (signed GitHub webhook), and before each scheduled report',
      'Branches: a project can analyze the branch you deploy; each branch of a repository is its own project',
      'Production metrics as runtime evidence: connect a project to its Prometheus endpoint; every analysis reads it, shows the alerts that fire and the AI spend measured, and quantifies an impact only where a measured series bounds it (CLI --metrics-url, MCP metrics_url)',
      'Every opportunity shows its rank among the open ones and the priority formula with its own numbers',
      'Reasoning by Claude through the official SDK, for every open opportunity: each finding checked against its code, what its priority and effort mean in your project, a fix plan; then a brief of the analysis (where to start, likely noise, what drives the health index). The model sets no number; an answer with a figure that is not in the evidence is rejected',
      'Everything is Apache-2.0, SAML SSO and the audit trail included: no feature is held back for a paid plan',
      'One health index for every surface, with its formula stated',
      'The health index judged over a project\'s size: points divided over its product code in units of 20,000 lines, so a project up to that size keeps its number and a larger one is judged by how dense its findings are, not how many; a score from before the size was counted is not compared with one divided over a larger size',
      'Dashboard rewritten on the real API: no invented numbers, accessible (WCAG 2.1 AA checks), works on phones',
      'MCP: server-backed tools authenticate with an API key, read the server’s real projects, timeline, reports and webhooks, and say what to do when the server is unreachable, refuses the key or has nothing analyzed yet',
      'What a change does, before it lands: recurrsive change, MCP check_change and the Action\'s base input say what a change introduces, fixes and suppresses against its base, judged by the gate; a file a rule could not judge is never counted as fixed',
      'Opportunities worked in the repository\'s own GitHub issues: accepted opens the issue, a verified fix closes it with the evidence, a regression reopens it, a rejection closes it as not planned; a security or privacy finding is never opened on a public repository',
      'What to do now, on every surface: each opportunity once, in the first section it fits (came back, fails the gate, needs a decision, accepted, waiting for an analysis), the one to do next with its code and why it comes first; the Overview, recurrsive next, the API and MCP give the same answer',
      'The code is on the page: an opportunity shows the lines of each place it points at, how to fix it, the decision, then what it rests on, and hands itself to your coding agent with a prompt you can read first',
      'Decide by keyboard, on several at once, and take it back: every decision can be undone until the next analysis, from the page, the CLI, the API and MCP, and an issue it opened is closed',
      'One place to find anything and do anything, on every page: what can be done there, every page and project, and the project’s opportunities, findings and code by name, text, file or id',
      'This website shows the product: a real result with its code, a fix followed to its check, every rule with how sure it is and why, and what it does not do yet, all written by runs of the product',
      'References printed from the product: every operation of the API with the role it needs and what it takes, every MCP tool with whether it only reads, every command and every rule; a server describes its own API on a page that loads nothing',
      'Every page of this website is also Markdown, for an assistant: at its address with .md after it, listed in /llms.txt; the documentation has its own navigation',
      'MCP prompt fix_opportunity: the loop an agent works an opportunity in, edit by edit, until the change passes',
      'Removed: simulations, forecasting, multi-agent debate, marketplace, plugins, multi-tenancy, data masking, GraphQL and the Apache AGE backend, which returned invented data or did nothing',
    ],
  },
];

export default function ChangelogPage() {
  return (
    <div>
      {/* ── Hero ───────────────────────────────────────────────────────── */}
      <section
        className="section-sm"
        style={{ textAlign: 'center' }}
      >
        <div className="container">
          <span className="badge badge-accent">
            <History size={14} /> Releases
          </span>
          <h1
            style={{ marginTop: 'var(--rc-space-6)', maxWidth: 600, marginInline: 'auto' }}
          >
            Changelog
          </h1>
          <p
            style={{
              color: 'var(--rc-text-secondary)',
              fontSize: '1.15rem',
              maxWidth: 520,
              marginInline: 'auto',
              marginTop: 'var(--rc-space-6)',
            }}
          >
            What changed. Nothing has been released yet: the entry below is the work so far. Earlier entries
            described features that were never implemented and have been removed; the repository history is the
            full record.
          </p>
        </div>
      </section>

      {/* ── Release Timeline ──────────────────────────────────────────── */}
      <section className="section-sm">
        <div className="container" style={{ maxWidth: 820, marginInline: 'auto' }}>
          <div style={{ position: 'relative' }}>
            {/* Vertical line */}
            <div
              style={{
                position: 'absolute',
                left: 19,
                top: 0,
                bottom: 0,
                width: 2,
                background:
                  'var(--rc-border-strong)',
                borderRadius: 1,
              }}
            />

            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--rc-space-16)' }}>
              {releases.map((release) => {
                const Icon = release.icon;
                return (
                  <div key={release.version} style={{ display: 'flex', gap: 'var(--rc-space-8)', position: 'relative' }}>
                    {/* Dot */}
                    <div
                      style={{
                        width: 40,
                        height: 40,
                        minWidth: 40,
                        borderRadius: 'var(--rc-radius-pill)',
                        background: 'var(--rc-bg-canvas)',
                        border: `2px solid ${release.color}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 1,
                      }}
                    >
                      <Icon size={18} style={{ color: release.color }} />
                    </div>

                    {/* Card */}
                    <div className="card" style={{ flex: 1 }}>
                      {/* Header */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 'var(--rc-space-4)',
                          marginBottom: 'var(--rc-space-4)',
                          flexWrap: 'wrap',
                        }}
                      >
                        {/* Version badge */}
                        <span
                          className="badge text-mono"
                          style={{
                            background: `${release.color}18`,
                            color: release.color,
                            border: `1px solid ${release.color}35`,
                            fontWeight: 700,
                            fontSize: '0.82rem',
                          }}
                        >
                          <Tag size={12} /> {release.version}
                        </span>
                        {release.latest && (
                          <span className="badge badge-green" style={{ fontSize: '0.72rem' }}>
                            Latest
                          </span>
                        )}
                        <span
                          style={{
                            color: 'var(--rc-text-tertiary)',
                            fontSize: '0.85rem',
                            marginLeft: 'auto',
                          }}
                        >
                          {release.date}
                        </span>
                      </div>

                      <h3
                        style={{
                          fontSize: '1.2rem',
                          marginBottom: 'var(--rc-space-4)',
                        }}
                      >
                        {release.title}
                      </h3>

                      {/* Changes list */}
                      <ul
                        style={{
                          listStyle: 'none',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 'var(--rc-space-2)',
                        }}
                      >
                        {release.changes.map((change, i) => (
                          <li
                            key={i}
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: 'var(--rc-space-2)',
                              color: 'var(--rc-text-secondary)',
                              fontSize: '0.92rem',
                              lineHeight: 1.6,
                            }}
                          >
                            <span
                              style={{
                                width: 6,
                                height: 6,
                                minWidth: 6,
                                borderRadius: 'var(--rc-radius-pill)',
                                background: release.color,
                                marginTop: 8,
                                opacity: 0.7,
                              }}
                            />
                            {change}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ── Footer CTA ────────────────────────────────────────────────── */}
      <section className="section" style={{ background: 'var(--rc-bg-sidebar)' }}>
        <div className="container" style={{ textAlign: 'center' }}>
          <h2 style={{ marginBottom: 'var(--rc-space-4)' }}>
            Want to Contribute?
          </h2>
          <p
            style={{
              color: 'var(--rc-text-secondary)',
              fontSize: '1.05rem',
              maxWidth: 520,
              marginInline: 'auto',
              marginBottom: 'var(--rc-space-8)',
            }}
          >
            Recurrsive is open source under Apache 2.0. Check out the repo, open an issue, or submit
            a pull request.
          </p>
          <div style={{ display: 'flex', gap: 'var(--rc-space-4)', justifyContent: 'center', flexWrap: 'wrap' }}>
            <a
              href="https://github.com/DATA-C-OU/Recurrsive"
              className="btn btn-primary btn-lg"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Code size={18} /> View on GitHub
            </a>
            <a href="/contact" className="btn btn-secondary btn-lg">
              <Rocket size={18} /> Request a Feature
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
