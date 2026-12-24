import type { Metadata } from 'next';
import { Code, DocPage, Section, Table } from '@/components/DocPage';

export const metadata: Metadata = {
  title: 'API reference · Docs',
  description: 'Authentication, roles, errors, the generated OpenAPI description, real-time events and signed webhooks.',
};

const VERIFY = `import { createHmac, timingSafeEqual } from 'node:crypto';

// rawBody: the exact bytes received; secret: the webhook's signing secret
export function verify(rawBody: Buffer, signatureHeader: string, secret: string): boolean {
  const expected = 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}`;

export default function ApiReferencePage() {
  return (
    <DocPage
      badge="API reference"
      title="REST API"
      intro={
        <p>
          The OpenAPI description is generated from the routes the server registers, so it cannot drift from the code. Fetch it from your
          server at <code>/api/v1/openapi.json</code>, or browse it at <code>/api/docs</code>.
        </p>
      }
    >
      <Section title="Authentication">
        <Code>{`curl -s -X POST $SERVER/api/v1/auth/login -H 'content-type: application/json' \\
  -d '{"username":"you","password":"…"}'           # → { data: { token, user } }
curl -s $SERVER/api/v1/opportunities -H "authorization: Bearer $TOKEN"
curl -s $SERVER/api/v1/opportunities -H "x-api-key: $API_KEY"   # your own key: Your account → API keys`}</Code>
        <p>
          Sessions have a fixed lifetime and can be revoked (sign out, password or role change). An API key is personal: it acts as the
          person who created it, never above their current role, and stops working when they are disabled; an admin sees and can revoke every
          key. Every operation in the OpenAPI document
          carries <code>x-required-role</code>: <code>public</code>, <code>viewer</code>, <code>analyst</code> or <code>admin</code>.
        </p>
      </Section>

      <Section title="Common operations">
        <p>
          A server keeps each project apart. Routes about a project take <code>?project=&lt;slug&gt;</code>; a server with one project
          reads it without, and a server with several answers <code>400 PROJECT_REQUIRED</code> naming them, so what a request reads
          never changes because another project was analyzed.
        </p>
        <Table
          head={['Operation', 'What it does']}
          rows={[
            [<code key="a">POST /api/v1/analyze</code>, <>Analyze <code>{'{ gitUrl, branch? }'}</code> or an allowed local <code>{'{ path }'}</code>; 202, then progress over WebSocket</>],
            [<code key="b">GET /api/v1/analysis/status</code>, 'Phase, progress and errors of the project’s analysis; GET /api/v1/analysis/queue: what the workspace is analyzing and what waits'],
            [<code key="c">GET /api/v1/opportunities</code>, 'Ranked opportunities of the project’s latest analysis'],
            [<code key="d">PATCH /api/v1/opportunities/:id</code>, <>Record a decision: <code>{'{ status, reason?, false_positive? }'}</code> (a rejection says whether the finding was wrong here, which recalibrates the rule); invalid transitions get 409</>],
            [<code key="e">GET /api/v1/findings</code>, 'Findings with locations, evidence and confidence basis'],
            [<code key="f">GET /api/v1/rules</code>, 'Rule catalog with precision, basis, rationale, fix; PUT /api/v1/rules/:id enables or disables'],
            [<code key="g">GET /api/v1/outcomes</code>, 'Verified fixes, progress, regressions and no-longer-detected, newest first'],
            [<code key="h">GET /api/v1/reports/:format</code>, 'Report of the project’s latest analysis: markdown, html, json or sarif'],
            [<code key="j">POST /api/v1/hooks/github</code>, <>GitHub push deliveries, verified by <code>X-Hub-Signature-256</code> with the secret an admin generates (<code>POST /api/v1/push-hook/secret</code>); a push to the branch a project tracks (its own, or the repository&apos;s default) re-analyzes it</>],
            [<code key="i">PUT /api/v1/git-credentials/:host</code>, <>Admin: store a read-only token <code>{'{ token, username? }'}</code> for cloning private repositories from that host; GET lists hosts (never tokens), DELETE removes</>],
            [<code key="m">PUT /api/v1/connections/issues/projects/:project</code>, <>Admin: work a project&apos;s opportunities in its repository&apos;s GitHub issues <code>{'{ enabled }'}</code>: accepted opens the issue, a verified fix closes it with the evidence, a regression reopens it, a rejection closes it as not planned; a security or privacy finding is never opened on a public repository. The host&apos;s token: <code>PUT /api/v1/connections/issues/hosts/:host</code>; GET /api/v1/connections/issues lists hosts (never tokens) and projects</>],
            [<code key="k">PUT /api/v1/production/source</code>, <>Admin: connect the project&apos;s Prometheus metrics <code>{'{ url, token? }'}</code> (token sent as a bearer, stored encrypted, never returned) and read them at once; every analysis reads them first. DELETE removes</>],
            [<code key="l">GET /api/v1/production</code>, 'The latest read of the project’s production metrics: series, firing alerts, the AI spend measured over 24 h, or why the read failed; POST /api/v1/production/read reads now'],
          ]}
        />
      </Section>

      <Section title="Errors">
        <p>
          Errors are <code>{'{ error, message }'}</code> with the HTTP status. Request bodies are validated against JSON schemas: unknown
          fields are rejected with 400 rather than ignored. Before the first analysis, analysis endpoints answer 404 with{' '}
          <code>code: &quot;NO_ANALYSIS&quot;</code>.
        </p>
      </Section>

      <Section title="Real-time events">
        <p>
          A WebSocket at <code>/ws</code> streams <code>analysis:started</code>, <code>analysis:progress</code>,{' '}
          <code>analysis:finding</code>, <code>analysis:complete</code>, <code>analysis:error</code>, <code>opportunity:updated</code> and <code>opportunity:issue</code>, each
          with the project it is about. Open it with a one-time ticket: <code>POST /api/v1/auth/ws-ticket</code> (signed in, or with an API
          key) answers <code>{'{ ticket, expires_in }'}</code>, and <code>/ws?ticket=…</code> accepts it once within 30 seconds. No session
          token or API key goes in the address. The stream is one-way, and it closes with code 4001 when the session or key it was opened
          with ends.
        </p>
      </Section>

      <Section title="Webhooks">
        <Table
          head={['Event', 'When']}
          rows={[
            ['analysis.complete', 'An analysis finished (counts, duration)'],
            ['analysis.failed', 'An analysis failed (error message)'],
            ['opportunity.created', 'An analysis found opportunities that were not there before (one event per run)'],
            ['opportunity.updated', "Someone changed an opportunity's status (from, to, reason), or took the change back (undone)"],
            ['outcome.validated', 'Re-analysis confirmed a tracked fix'],
            ['outcome.regressed', 'A validated fix came back'],
            ['report.generated', 'A scheduled report produced its files (download URLs)'],
          ].map(([event, when]) => [<code key="e">{event}</code>, when])}
        />
        <p>
          Deliveries are POSTs with <code>X-Recurrsive-Event</code> and a delivery ID in <code>X-Recurrsive-Delivery</code> that stays the
          same across retries (network errors, timeouts, 408, 429 and 5xx are retried with backoff). With a signing secret, the raw body is
          signed: <code>X-Recurrsive-Signature: sha256=&lt;hex&gt;</code>. Verify it before trusting the payload:
        </p>
        <Code label="Verify a webhook signature (Node.js)">{VERIFY}</Code>
      </Section>
    </DocPage>
  );
}
