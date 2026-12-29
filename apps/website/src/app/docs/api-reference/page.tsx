import { Code, DocPage, Section, Table } from '@/components/DocPage';
import { OperationEntry } from '@/components/Reference';
import { Inline } from '@/components/Result';
import { pageAt, pageMetadata } from '@/lib/pages';
import { API, DELIVERIES, OPERATIONS } from '@/lib/references';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/docs/api-reference');

const VERIFY = `import { createHmac, timingSafeEqual } from 'node:crypto';

// rawBody: the exact bytes received; secret: the webhook's signing secret
export function verify(rawBody: Buffer, signatureHeader: string, secret: string): boolean {
  const expected = 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}`;

const DELIVERY = `{
  "event": "outcome.regressed",
  "timestamp": "2026-12-25T11:19:42.000Z",
  "project": { "id": "18fba484-…", "name": "storefront", "slug": "storefront" },
  "url": "https://${PRODUCT.id}.example.com/projects/storefront/opportunities/fe395f56-…",   // the dashboard's page about it
  "data": { "ruleId": "security.hardcoded-credential", "before": 0, "after": 1, "title": "…", "severity": "critical", … }
}`;

export default function ApiReferencePage() {
  return (
    <DocPage
      page={pageAt('/docs/api-reference')}
      intro={
        <p>
          The server&apos;s REST API: all {OPERATIONS.length} operations, with the role each needs, what it takes and what it answers, printed from the routes the server
          registers and the code that answers them. Your own server describes itself the same way: as a page at <code>/api/docs</code>, and as an OpenAPI document
          at <code>/api/v1/openapi.json</code>, which any API client imports.
        </p>
      }
    >
      <Section title="Authentication">
        <Code label="Sign in, then ask">{`curl -s -X POST $SERVER/api/v1/auth/login -H 'content-type: application/json' \\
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

      <Section title="Which project">
        <p>
          A server keeps each project apart. Routes about a project take <code>?project=&lt;id or slug&gt;</code>; a server with one project
          reads it without, and a server with several answers <code>400 PROJECT_REQUIRED</code> naming them, so what a request reads
          never changes because another project was analyzed.
        </p>
        <Code label="A first analysis over the API">{`curl -s -X POST $SERVER/api/v1/analyze -H "x-api-key: $API_KEY" -H 'content-type: application/json' \\
  -d '{"gitUrl":"https://github.com/OWASP/NodeGoat"}'      # → 202 { project: { slug: "nodegoat", … }, status }
curl -s "$SERVER/api/v1/analysis/status?project=nodegoat" -H "x-api-key: $API_KEY"
curl -s "$SERVER/api/v1/inbox?project=nodegoat" -H "x-api-key: $API_KEY"      # what to do now, and why
curl -s -X POST "$SERVER/api/v1/analyze?project=nodegoat" -H "x-api-key: $API_KEY"      # again, after a fix: by its name, at the address it has`}</Code>
      </Section>

      <Section title="Errors">
        <p>
          What is refused, or fails, is <code>{'{ error, message }'}</code> with the HTTP status, and a <code>code</code> where a program
          has a reason to tell from another: each operation below names its own. Any operation may answer 401 or 403 to a caller without the
          role it needs, 429 to one that asks too often, and 500, with the request to quote. A parameter or a field an
          operation does not take, or a value outside its list, is a 400 that names it, never ignored. Before the first analysis, what
          reads its results answers 404 with <code>code: &quot;NO_ANALYSIS&quot;</code>.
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

      <Section title="Webhook deliveries">
        <p>
          A webhook posts what happens to an address, and an address is enough to add one, on the dashboard, with <code>{PRODUCT.command} webhooks add</code> or
          with <code>POST /api/v1/webhooks</code>. What it is sent follows from who reads it, and can be chosen: the events, the projects, and
          from which severity up.
        </p>
        <Table head={['Form', 'Sent when nobody says']} rows={DELIVERIES.formats.map((f) => [<code key="f">{f.format}</code>, f.sends])} />
        <Table head={['Event', 'When']} rows={DELIVERIES.events.map((e) => [<code key="e">{e.event}</code>, e.says])} />
        <Code label="A delivery, as JSON">{DELIVERY}</Code>
        <p>
          Deliveries are POSTs with <code>{PRODUCT.header}Event</code> and a delivery ID in <code>{PRODUCT.header}Delivery</code> that stays the
          same across retries (network errors, timeouts, 408, 429 and 5xx are retried with backoff). A webhook is sent the event <code>test</code> when
          it is added, and whenever somebody asks. With a signing secret, the raw body of a JSON delivery is
          signed: <code>{PRODUCT.header}Signature: sha256=&lt;hex&gt;</code>. Verify it before trusting the payload:
        </p>
        <Code label="Verify a webhook signature (Node.js)">{VERIFY}</Code>
      </Section>
      {API.map((area) => (
        <Section key={area.id} id={area.id} title={area.name}>
          <p><Inline text={area.says} /></p>
          {area.operations.map((o) => <OperationEntry key={`${o.method} ${o.path}`} operation={o} />)}
        </Section>
      ))}
    </DocPage>
  );
}
