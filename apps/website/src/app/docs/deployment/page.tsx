import { Code, DocPage, Section, Table } from '@/components/DocPage';
import { pageAt, pageMetadata } from '@/lib/pages';
import { SELF_HOST } from '@/lib/self-hosting';

export const metadata = pageMetadata('/docs/deployment');

export default function DeploymentPage() {
  return (
    <DocPage
      page={pageAt('/docs/deployment')}
      title="Self-hosting"
      intro={
        <p>
          Three services: the <strong>server</strong> (API, WebSocket, analysis), the <strong>dashboard</strong> and the{' '}
          <strong>website</strong>. Server state lives in SQLite on a volume, or in PostgreSQL when <code>DATABASE_URL</code> is set; each
          project's knowledge graph is a SQLite file of its own, next to it.
        </p>
      }
    >
      <Section title="Docker Compose">
        <Code label="On one machine">{SELF_HOST}</Code>
        <p>
          Open the dashboard on port 3100, enter the <code>SETUP_TOKEN</code> and create the first admin. Without the token nobody who merely
          reaches a fresh deployment can claim it. Every setting goes in <code>.env</code>, and <code>docker compose up -d</code> applies a
          change. Keep the file: what the server stores is read with its <code>SECRETS_ENCRYPTION_KEY</code>.
        </p>
        <Code label="On a domain, behind a proxy that serves HTTPS (.env)">{`CORS_ORIGIN=https://app.example.com            # the dashboard
PUBLIC_URL=https://api.example.com             # the server
RECURRSIVE_WS_URL=wss://api.example.com/ws     # live updates, from the browser
TRUST_PROXY=1`}</Code>
      </Section>

      <Section title="EasyPanel">
        <p>
          <code>easypanel.json</code> describes the three services and a PostgreSQL for server state, and contains no secrets. Set <code>JWT_SECRET</code>,{' '}
          <code>SECRETS_ENCRYPTION_KEY</code>, <code>SETUP_TOKEN</code>, <code>PUBLIC_URL</code>, <code>CORS_ORIGIN</code> and{' '}
          <code>TRUST_PROXY=1</code>, and mount a volume at <code>/app/data</code>. Give the dashboard <code>INTERNAL_API_URL</code> (the
          server inside the network) and <code>RECURRSIVE_WS_URL</code> (the server&apos;s public <code>wss://…/ws</code>).
        </p>
      </Section>

      <Section title="Configuration">
        <p>
          <code>.env.example</code> lists every setting the code reads, with its default. In production the server refuses to start when{' '}
          <code>JWT_SECRET</code> is missing, short or a placeholder, when <code>SECRETS_ENCRYPTION_KEY</code> (which encrypts repository
          tokens and the push webhook secret) is missing or weak. There are no built-in accounts: first-run setup makes the first admin.
        </p>
        <Table
          head={['Variable', 'Purpose']}
          rows={[
            ['DATABASE_PATH / DATABASE_URL', 'SQLite file (default) or PostgreSQL for server state'],
            ['GRAPH_DB_PATH', 'Where knowledge graphs live: one file per project in graphs/ next to this path (default: next to DATABASE_PATH)'],
            ['RECURRSIVE_ALLOWED_PATHS', 'Local directories the API may analyze; unset means git URLs only'],
            ['RECURRSIVE_CLONE_DIR', 'Where git URLs are cloned for analysis (removed afterwards)'],
            ['TRUST_PROXY', 'Reverse-proxy hops to trust for client IPs (1 behind Traefik or nginx)'],
            ['RATE_LIMIT_MAX', 'Requests per minute per client IP (default 100)'],
            ['SESSION_MAX_AGE_HOURS', 'Absolute session lifetime (default 168)'],
            ['OUTBOUND_ALLOWED_HOSTS', 'Internal hosts webhooks or git may reach (public addresses only by default)'],
            ['RECURRSIVE_LLM_API_KEY', 'Optional: a language model’s key. It answers what people ask in the dashboard, writes the fixes they ask for, and explains opportunities once an admin turns that on'],
          ].map(([v, p]) => [<code key="v">{v}</code>, p])}
        />
      </Section>

      <Section title="Operations">
        <ul style={{ paddingLeft: '1.2rem', display: 'grid', gap: 'var(--rc-space-2)' }}>
          <li>After a restart the server reopens the project it analyzed last; results, decisions and history are persisted.</li>
          <li><code>GET /health</code> is the unauthenticated liveness check used by the container health check.</li>
          <li>Back up <code>/app/data</code> (or the PostgreSQL database): it holds users, decisions, outcomes, settings and the graph.</li>
          <li>Projects stay current by themselves: every 15 minutes the server asks each repository which commit its branch is at, and analyzes again what is out of date, after an upgrade too. It waits for everybody’s own analyses and rests after each; <em>Settings → Staying current</em> turns it off, for all projects or, in a project’s settings, for one.</li>
          <li>Private repositories: an admin adds a read-only token for the git host under <em>Settings → Repository access</em> (for GitHub, a fine-grained token with Contents: read). Tokens are stored encrypted with <code>SECRETS_ENCRYPTION_KEY</code>, sent only to that host over HTTPS, and never shown again; if the key changes, save them again. Credentials in the URL itself are refused.</li>
        </ul>
      </Section>
    </DocPage>
  );
}
