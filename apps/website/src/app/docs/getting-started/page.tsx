import Link from 'next/link';
import { Code, DocPage, Section } from '@/components/DocPage';
import { BUILD, INSTALL, INSTALL_ON_WINDOWS } from '@/lib/site';
import { pageAt, pageMetadata } from '@/lib/pages';
import { SELF_HOST } from '@/lib/self-hosting';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/docs/getting-started');

const CI_WORKFLOW = `name: ${PRODUCT.id}
on: [pull_request]
permissions:
  contents: read
  security-events: write   # to upload SARIF to code scanning
jobs:
  analyze:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }                    # the base and the history the analysis reads
      - uses: ${PRODUCT.repository}@<commit or tag>   # builds the CLI, analyses, writes ${PRODUCT.id}.sarif
        with:
          gate: true                                # optional: fail the job when the gate fails
          base: \${{ github.event.pull_request.base.sha }}   # judge what the change does
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with: { sarif_file: ${PRODUCT.id}.sarif }`;

const GATE_CONFIG = `{
  "gate": {
    "fail_on": "critical",
    "fail_on_added": "high",
    "warn_on": "medium",
    "categories": { "security": { "fail_on": "medium" } },
    "rules": { "docs.missing-readme": { "fail_on": "none", "warn_on": "none" } }
  }
}`;

export default function GettingStartedPage() {
  return (
    <DocPage
      page={pageAt('/docs/getting-started')}
      intro={<p>Your first analysis, on your own code, a minute from now. Analysis is local: nothing leaves your machine unless you configure a language model for explanations, pass a metrics URL (one read of your deployment's metrics) or ask for the lookup of known vulnerabilities (the names and versions in your lockfiles, sent to osv.dev).</p>}
    >
      <Section id="install" title="1. Install the command line">
        <Code label="Linux and macOS">{INSTALL}</Code>
        <Code label="Windows, in PowerShell">{INSTALL_ON_WINDOWS}</Code>
        <p>
          It installs for you alone and asks for no administrator. Everything it needs comes in one archive, whose checksum it checks: nothing is
          built, and no package registry is asked. It runs on the Node.js you have, from 22.12 on, and fetches one for itself from nodejs.org where there is none.
          The same line brings it up to date. The program is in <code>~/.local/share/{PRODUCT.command}</code> and what you type
          in <code>~/.local/bin</code> (on Windows, both in <code>%LOCALAPPDATA%\{PRODUCT.command}</code>); <a href="/install.sh">the
          installer</a> says at its top what else it writes. With <code>| sh -s -- --remove</code> at its end, the first line takes all of it away.
        </p>
        <p>
          Every change to it is installed and run on Linux, macOS and Windows, on x64 and on ARM, before it is handed out. On Alpine, where nodejs.org has no Node.js, <code>apk add nodejs</code> first.
          A server of your own gives the same two lines, with its address in them, under <em>Agents</em>: the version it hands out is the one it runs.
        </p>
        <Section title="Or build it from its source" level={3}>
          <p>With git, Node.js 22 and pnpm:</p>
          <Code label="Build">{BUILD}</Code>
        </Section>
      </Section>

      <Section title="2. Analyze a repository">
        <Code label="Analyze">{`${PRODUCT.command} analyze /path/to/your/repo`}</Code>
        <p>
          It parses TypeScript, JavaScript, Python and Go (and the script of Vue, Svelte and Astro components), builds the knowledge graph and prints the ranked opportunities. Results are
          written to <code>{PRODUCT.folder}/</code> in the repository: <code>opportunities.json</code>, <code>findings.json</code>,{' '}
          <code>code.json</code> (the lines they point at), <code>analysis.json</code>, <code>graph.db</code> and a report. The first analysis also writes{' '}
          <code>{PRODUCT.folder}/.gitignore</code>, which keeps those results out of git and leaves the project&apos;s configuration
          (<code>{PRODUCT.folder}/config.json</code>, below) to be committed. <code>{PRODUCT.command} init</code> writes that configuration and says
          what an analysis will read here.
        </p>
      </Section>

      <Section title="3. Read and decide">
        <Code label="Review">{`${PRODUCT.command} next                                # what to do now, why, and its code
${PRODUCT.command} opportunities                       # ranked list
${PRODUCT.command} opportunities <id>                   # the code of each case, confidence, effort, validation plan
${PRODUCT.command} opportunities --prompt <id>          # hand it to your coding agent
${PRODUCT.command} fix <id>                             # or have your model write the fix, and the rules prove it
${PRODUCT.command} opportunities --accept <id> --reason "this sprint"
${PRODUCT.command} opportunities --reject <id> --false-positive --reason "generated code"
${PRODUCT.command} opportunities --undo <id>            # take the latest decision back
${PRODUCT.command} report --format html > report.html   # the report of the latest analysis, to share`}</Code>
        <p>
          Each opportunity states the rule&apos;s precision and its basis, the effort formula, and either a quantified impact or the data
          that would quantify it. Decisions carry over to the next <code>analyze</code>; a rejection with <code>--false-positive</code>{' '}
          lowers that rule&apos;s confidence for your project. Re-run <code>analyze</code> after a fix: an accepted opportunity is
          validated when its rule stops firing, and reopened as a regression if it fires again.
        </p>
        <Section title="Suppress a finding" level={3}>
          <p>
            To accept one location on purpose, say so in the code, where it is reviewed with the change. The reason is required;
            a suppression that matches nothing any more is reported so it gets removed, and a suppressed location is never counted as a fix.
          </p>
          <Code label="Suppressions">{`const jitter = Math.random(); // ${PRODUCT.ignoreMarker} security.insecure-random-token -- animation jitter, not a secret

# ${PRODUCT.ignoreFile} at the repository root: <rule-id> <path pattern> -- <reason>
docs.undocumented-env-vars scripts/** -- local tooling, not deployed`}</Code>
        </Section>
      </Section>

      <Section title="4. Gate pull requests in CI">
        <p>
          The repository is also a GitHub Action: it builds the CLI, analyzes the checkout and writes <code>{PRODUCT.id}.sarif</code>,
          which code scanning shows inline on pull requests. Pin a commit or tag you have reviewed.
        </p>
        <Code label="GitHub Actions workflow">{CI_WORKFLOW}</Code>
        <p>
          <code>gate: true</code> fails the job when the repository&apos;s gate fails (the CLI&apos;s <code>analyze --gate</code>, exit
          code 2). The gate reads the open opportunities and asks two things of each: what the code added to it since it was first
          found fails the gate at <code>high</code> or above, and the opportunity as it stands, whenever it came, fails it at{' '}
          <code>critical</code> and warns at <code>medium</code>. So a codebase that was there before anybody looked is not failed for
          all it holds, and is held to adding no more of it. What was added is known where one analysis follows another: on a server,
          and in a directory <code>{PRODUCT.command} analyze</code> has written to before. A CI job starts from a fresh checkout, with no
          analysis before it: there <code>base</code> (below) judges what a pull request adds, and <code>fail-on: high</code> holds the
          repository to all it holds. An analysis in which an analyzer failed cannot pass. A fix the next analysis checks clears it, and so does a suppression
          written in the repository with its reason (a <code>{PRODUCT.ignoreMarker}</code> comment, or a line of{' '}
          <code>{PRODUCT.ignoreFile}</code>). A decision recorded with <code>{PRODUCT.command} opportunities --reject</code> stays in the checkout
          it was made in, so CI does not have it; a decision made on a server is everyone&apos;s. <code>{PRODUCT.command} gate</code> gives the verdict for the latest analysis, and the dashboard&apos;s Overview,
          the API (<code>GET /api/v1/gate</code>) and MCP (<code>check_gate_here</code>) give the same one.
        </p>
        <p>
          With <code>base</code>, the job judges what the pull request does rather than the repository as it stands: the base and the
          head are analyzed by the same rules, the job&apos;s summary shows each finding the change introduces with its code and its fix, lists those it fixes and suppresses,
          and <code>gate: true</code> fails it only on a finding the change introduces at or above the failing threshold, so older
          findings do not block it. The same answer comes from <code>{PRODUCT.command} change</code> before a push and from MCP&apos;s{' '}
          <code>check_change_here</code> for a coding agent between two edits.
        </p>
        <p>
          A repository states its own thresholds under <code>gate</code> in its configuration, committed with the code. The most
          specific statement wins: a rule&apos;s, then its category&apos;s, then the project&apos;s. The file below says
          the defaults out. A <code>fail_on</code> stated alone is the one threshold for everything, added or not, and{' '}
          <code>fail-on</code> on the action (<code>--fail-on</code> on the CLI) is that for one run.
        </p>
        <Code label={`${PRODUCT.folder}/config.json`}>{GATE_CONFIG}</Code>
        <p>
          Another pipeline needs no action: the line that installs the command line, then <code>{PRODUCT.command} change --base</code> and
          the commit or branch to judge against, which ends with exit code 2 when the gate does not pass. It is then at <code>~/.local/bin/{PRODUCT.command}</code>.
        </p>
      </Section>

      <Section title="5. Run the server and dashboard (optional)">
        <p>
          For a team: decisions shared across people, outcomes over time, the rule catalog, scheduled reports, webhooks, SSO and an
          audit trail.
        </p>
        <Code label="Docker Compose">{SELF_HOST}</Code>
        <p>
          Add a project with its git URL and click <em>Analyze</em>. Public repositories work by URL. For private ones, an admin first adds a
          read-only token for the host under <em>Settings → Repository access</em>. You can also run the CLI in your CI, or mount the
          checkout on the server and allow its directory with <code>{PRODUCT.setting('ALLOWED_PATHS')}</code>. See{' '}
          <Link href="/docs/deployment">Deployment</Link>.
        </p>
        <p>
          Each repository is its own project with its own results, decisions and history (give a branch, such as the one you
          deploy, to analyze that branch; each branch is its own project). The dashboard's home lists the projects; each opens on
          its own pages (<code>/projects/&lt;name&gt;/…</code>), and the breadcrumb switches to the same page of another project. A project then stays current by itself: every quarter of an hour the server
          looks whether its code has moved, and analyzes it again, so a fix is verified with nobody clicking <em>Analyze</em> and nothing set
          up at the repository&apos;s host. For a push to be analyzed at once, turn on <em>Settings → Re-analyze on push</em> and add the GitHub
          webhook it describes; for a report on a schedule, <em>Project settings → New schedule for this project</em>. A script or a deploy step asks by the project&apos;s name and waits for
          the end: <code>{PRODUCT.command} projects analyze &lt;id or slug&gt; --wait</code> (exit code 1 when the analysis fails); a coding
          agent asks with the <code>start_analysis</code> tool. CLI
          server commands take <code>--project &lt;id or slug&gt;</code> (or <code>{PRODUCT.setting('PROJECT')}</code>).
        </p>
        <p>
          With <code>{PRODUCT.setting('LLM_API_KEY')}</code> set on the server, you ask in your own words: on the home page, or beside any other page
          with <em>Ask</em> (the key <code>q</code>), where &ldquo;this&rdquo; is what the page shows. The model looks up what it needs with your own rights, and you see
          each thing it looks at. Its links lead only to what it read. It changes nothing: a decision or an analysis it proposes is a
          card, and happens when you press it. Conversations are yours alone. An admin turns the assistant off under{' '}
          <em>Settings</em>, or keeps one project from every model in that project&apos;s settings.
        </p>
        <p>
          With the same key, <em>Write a fix</em> stands under the code of each case of an opportunity. The model writes the change after how the
          rest of the project does the same thing, and the rules read it on a copy: it is a fix when the finding is gone, no rule finds anything
          new, every file still parses and every import still leads to a file. The model is told what they refuse and tries again, three times in all; what they still refuse is shown with the reason,
          and not called a fix. You get a patch for <code>git apply</code> and what is left to you. Your repository is not touched, and nothing
          of it is run, so its tests are yours to run. On GitHub, an admin can turn on <em>Pull requests</em> for a project (Integrations,{' '}
          <em>GitHub</em>): a proven fix then has a button that opens it, on a branch of its own that starts from the commit it was proven on. Nothing is merged. In a terminal it is <code>{PRODUCT.command} fix &lt;id&gt;</code>, where <code>--apply</code>{' '}
          makes a proven change in your working tree. It is not written where a command makes the fix, or for what the git history judges.
        </p>
        <p>
          To bring production into the analysis, an admin connects the project&apos;s metrics under <em>Production</em>: the URL
          where its deployment exposes Prometheus metrics (often <code>/metrics</code>) and, if needed, a read-only token. Every
          analysis reads them first; the page shows the alerts that fire and the AI spend the service measured, and an
          opportunity&apos;s impact is quantified only where a measured series bounds it. Locally:{' '}
          <code>{PRODUCT.setting('METRICS_TOKEN')}=… {PRODUCT.command} analyze . --metrics-url https://app.example.com/metrics</code>.
        </p>
        <p>
          The model&apos;s reading is the same step everywhere. On a server with <code>{PRODUCT.setting('LLM_API_KEY')}</code> set, analyses include it
          once an admin turns it on under <em>Settings</em>, for all projects, or in one project&apos;s settings for that one. Locally, ask for it:{' '}
          <code>{PRODUCT.setting('LLM_API_KEY')}=… {PRODUCT.command} analyze . --explain</code> explains each open opportunity with a verdict on the
          locations it read, debates those verdicts against more of the code and briefs the analysis; <code>{PRODUCT.command} opportunities &lt;id&gt;</code> and
          the report show it. It is asked again only for what changed, and an analysis without the flag asks no model.
        </p>
        <p>
          Known vulnerabilities of what the project installs are looked up when you ask:{' '}
          <code>{PRODUCT.command} analyze . --vulnerabilities</code> for one run, <code>{'vulnerabilities: { lookup: true }'}</code> in{' '}
          <code>{PRODUCT.folder}/config.json</code> for every run, or, on a server, an admin&apos;s setting under <em>Settings</em> for the
          workspace and under a project&apos;s settings for that project. The most specific choice wins: the project&apos;s, then the
          repository&apos;s own configuration (<code>lookup: false</code> keeps it from being looked up), then the workspace&apos;s. The names and versions in the lockfiles go to <a href="https://osv.dev">osv.dev</a> and nothing else does; names under a
          scope your <code>.npmrc</code> keeps on a registry of its own, and Go modules your builds take as private (<code>GOPRIVATE</code>), are never sent. Each vulnerable version is reported at the line that
          sets it, with the first version that fixes all its advisories (the database is asked about that version too) and with how the
          project reaches the package: the product imports it, or which of your own dependencies it is installed for, and whether that is for
          development alone. That sets its severity: what only development installs warns, and does not fail the default gate. Of a Go module it says whether
          the part at fault is imported. What to do is said once for many: the command that takes every fix your packages allow already, then the
          dependencies that keep others back. It does not trace whether the vulnerable function is called. A lookup that does not complete is said, and the gate does not pass on it.
        </p>
      </Section>

      <Section id="mcp" title="6. Give your coding agent the analysis (MCP)">
        <p>To your server, with the address of your dashboard. The agent opens it, and you say what it may do:</p>
        <Code label="Claude Code">{`claude mcp add --transport http ${PRODUCT.id} https://${PRODUCT.id}.example.com/mcp`}</Code>
        <p>To the directories of your machine, with no server, or with the one you signed in to with <code>{PRODUCT.command} login</code>:</p>
        <Code label="Claude Code">{`claude mcp add ${PRODUCT.id} -- ${PRODUCT.command} mcp`}</Code>
        <p>
          The agent reads the same list you do. On your machine it can also ask whether each of its edits helped.{' '}
          <Link href="/docs/mcp">Other clients, and every tool it has</Link>.
        </p>
      </Section>
    </DocPage>
  );
}
