import Link from 'next/link';
import { Code, DocPage, Section, Table } from '@/components/DocPage';
import { Shot } from '@/components/Picture';
import { INSTALL } from '@/lib/site';
import { pageAt, pageMetadata } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/docs/pull-requests');

const GITHUB = `name: ${PRODUCT.id}
on: [pull_request]
permissions:
  contents: read
jobs:
  change:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ${PRODUCT.repository}@<commit or tag>   # one you have read
        with:
          gate: true   # fail the job when the change does not pass`;

const GITLAB = `${PRODUCT.id}:
  image: node:22-bookworm
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - ${INSTALL}
    - ~/.local/bin/${PRODUCT.command} change
  artifacts:
    when: always
    reports:
      codequality: gl-code-quality-report.json`;

const AZURE = `steps:
  - checkout: self
    fetchDepth: 0
  - script: |
      ${INSTALL}
      ~/.local/bin/${PRODUCT.command} change`;

const BITBUCKET = `pipelines:
  pull-requests:
    '**':
      - step:
          image: node:22-bookworm
          clone: { depth: full }
          script:
            - ${INSTALL}
            - ~/.local/bin/${PRODUCT.command} change`;

const CODE_SCANNING = `permissions:
  contents: read
  security-events: write
# and after the action:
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

export default function PullRequestsPage() {
  return (
    <DocPage
      page={pageAt('/docs/pull-requests')}
      intro={
        <p>
          One command, <code>{PRODUCT.command} change</code>, says what a change introduces, fixes and suppresses. What was there before is not held
          against it. In a pipeline it finds what to compare with by itself and says each finding where the change is reviewed. Your code goes nowhere:
          the analysis runs in the job, and there is no account to make.
        </p>
      }
    >
      <Section title="In GitHub Actions">
        <Code label="A workflow: .github/workflows/review.yml">{GITHUB}</Code>
        <Shot name="remark" isFirst alt="The files of a pull request on GitHub. Under a line that evaluates what a request sends, a remark of the check: Dynamic code evaluation, request data is in it, and how to fix it." />
        <p>
          Each finding the change introduces stands beside its line under <em>Files changed</em>, with what is wrong and how to fix it. The job&apos;s summary
          has all of it with the code. It needs no token, no upload and no paid plan, on a private repository too. The checkout may be the usual one, of one
          commit: the other side is fetched. Without <code>gate</code> it tells and never fails the job.
        </p>
      </Section>

      <Section title="In GitLab CI/CD">
        <Code label="A job: .gitlab-ci.yml">{GITLAB}</Code>
        <p>
          The findings are in the merge request&apos;s Code Quality report, which every plan has; GitLab shows them beside the lines of the change on its
          Ultimate plan. The job fails when the change does not pass: give it <code>allow_failure: true</code> to be told and not stopped.
        </p>
      </Section>

      <Section title="In Azure Pipelines">
        <Code label="Steps: azure-pipelines.yml">{AZURE}</Code>
        <p>
          The findings are listed with the run&apos;s errors and warnings, each with its file and line, and the summary is under <em>Extensions</em>. A policy of
          the branch has to start the pipeline for a pull request: only then does Azure say which branch it goes to.
        </p>
      </Section>

      <Section title="In Bitbucket Pipelines, or another">
        <Code label="A step: bitbucket-pipelines.yml">{BITBUCKET}</Code>
        <p>
          The findings are in the step&apos;s log. Where a pipeline is none of these four, say what to compare with: <code>{PRODUCT.command} change --base origin/main</code>.
          The exit code says the rest: 0 it passes, 2 it does not, 1 it could not be judged. <code>--markdown</code> and <code>--json</code> print
          the same for a program of yours to post.
        </p>
      </Section>

      <Section title="How far each was tried">
        <p>
          On GitHub, every pull request of {PRODUCT.name} itself is checked this way. For the others the command follows what their makers document, and is
          tested with the checkouts and the variables they describe. It has not been seen in a pipeline of theirs yet; <Link href="/contact">tell us</Link> if
          it does not do what this page says.
        </p>
      </Section>

      <Section title="What the gate asks">
        <p>
          Of a change: that it introduces no finding at <code>high</code> or above. A finding with more places than it had, or a place made
          worse (a new route into an old shell command), counts as introduced.
        </p>
        <p>
          Of a repository as it stands, which is what the action judges on a push: that no open opportunity is <code>critical</code>, and that the code added to none at <code>high</code> or above since it was
          first found. So a codebase that was there before anybody looked is not failed for all it holds, and is held to adding no more of it. What was added is known
          where one analysis follows another, on a server or in a directory analyzed before. A fresh checkout has none before it: there <code>fail-on: high</code> holds the repository to all it holds.
        </p>
        <p>
          A fix clears it, and so does a suppression written in the code with its reason (<Link href="/docs/getting-started#suppress-a-finding">how</Link>). A decision recorded
          with <code>{PRODUCT.command} opportunities --reject</code> stays in the checkout it was made in, so a pipeline does not have it; one made on a server is everyone&apos;s.
          An analysis in which an analyzer failed never passes. <code>{PRODUCT.command} gate</code>, the dashboard&apos;s Overview, the API (<code>GET /api/v1/gate</code>) and
          MCP (<code>check_gate_here</code>) give the same verdict.
        </p>
        <p>
          A repository states its own thresholds, committed with the code. The most specific wins: a rule&apos;s, then its category&apos;s, then the
          project&apos;s. This file says the defaults out, with a stricter line for security and one rule left out. A <code>fail_on</code> stated alone is the one
          threshold for everything, added or not; <code>fail-on</code> on the action, or <code>--fail-on</code>, is that for one run.
        </p>
        <Code label={`${PRODUCT.folder}/config.json`}>{GATE_CONFIG}</Code>
      </Section>

      <Section title="What the action takes">
        <Table
          head={['Input', 'What it does']}
          rows={[
            [<code key="i">gate</code>, 'Fails the job when the gate does. Left out, it tells and does not fail.'],
            [<code key="i">fail-on</code>, 'One severity as the threshold for everything, for this run.'],
            [<code key="i">base</code>, 'What to compare with, where that is not the branch the pull request goes to.'],
            [<code key="i">path</code>, 'The directory to analyze, where that is not the whole repository.'],
            [<code key="i">vulnerabilities</code>, 'Also asks osv.dev about the versions your lockfiles install.'],
            [<code key="i">analyzers</code>, 'The analyzers to run, where that is not all of them.'],
            [<code key="i">sarif</code>, `Where the report of the whole repository is written (${PRODUCT.id}.sarif).`],
          ]}
        />
      </Section>

      <Section title="Keep it in code scanning too">
        <p>
          The action also writes everything the repository holds as SARIF. On a public repository, or with GitHub Code Security, code scanning keeps it as alerts:
        </p>
        <Code label="What to add to the workflow">{CODE_SCANNING}</Code>
      </Section>
    </DocPage>
  );
}
