import type { Metadata } from 'next';
import { Code, DocPage, Section, Table } from '@/components/DocPage';

export const metadata: Metadata = {
  title: 'Deployment: Recurrsive Docs',
  description: 'Run the Recurrsive server, dashboard and website with Docker Compose or EasyPanel, securely.',
};

export default function DeploymentPage() {
  return (
    <DocPage
      badge="Deployment"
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
        <Code>{`git clone https://github.com/DATA-C-OU/Recurrsive.git && cd Recurrsive
export POSTGRES_PASSWORD=$(openssl rand -hex 24) JWT_SECRET=$(openssl rand -hex 32)
export SECRETS_ENCRYPTION_KEY=$(openssl rand -hex 32) SETUP_TOKEN=$(openssl rand -hex 24)
docker compose -f docker/docker-compose.yml up --build -d
curl http://localhost:3000/health`}</Code>
        <p>
          Open the dashboard on port 3100, enter <code>SETUP_TOKEN</code> and create the first admin. Without the token nobody who merely
          reaches a fresh deployment can claim it.
        </p>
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
          <code>.env.example</code> lists every variable the code reads. In production the server refuses to start when{' '}
          <code>JWT_SECRET</code> is missing, short or a placeholder, when <code>SECRETS_ENCRYPTION_KEY</code> (which encrypts repository
          tokens and the push webhook secret) is missing or weak. There are no built-in accounts: first-run setup makes the first admin.
        </p>
        <Table
          head={['Variable', 'Purpose']}
          rows={[
            ['DATABASE_PATH / DATABASE_URL', 'SQLite file (default) or PostgreSQL for server state'],
            ['GRAPH_DB_PATH', 'Where knowledge graphs live: one file per project in graphs/ next to this path (default: next to DATABASE_PATH)'],
            ['RECURRSIVE_ALLOWED_PATHS', 'Local directories the API may analyse; unset means git URLs only'],
            ['RECURRSIVE_CLONE_DIR', 'Where git URLs are cloned for analysis (removed afterwards)'],
            ['TRUST_PROXY', 'Reverse-proxy hops to trust for client IPs (1 behind Traefik or nginx)'],
            ['RATE_LIMIT_MAX', 'Requests per minute per client IP (default 100)'],
            ['SESSION_MAX_AGE_HOURS', 'Absolute session lifetime (default 168)'],
            ['OUTBOUND_ALLOWED_HOSTS', 'Internal hosts webhooks or git may reach (public addresses only by default)'],
            ['RECURRSIVE_LLM_API_KEY', 'Optional: plain-language explanations of opportunities'],
            ['SLACK_WEBHOOK_URL', 'Optional: Slack messages for failures, regressions and new critical or high opportunities'],
          ].map(([v, p]) => [<code key="v">{v}</code>, p])}
        />
      </Section>

      <Section title="Operations">
        <ul style={{ paddingLeft: '1.2rem', display: 'grid', gap: 'var(--space-sm)' }}>
          <li>After a restart the server reopens the project it analysed last; results, decisions and history are persisted.</li>
          <li><code>GET /health</code> is the unauthenticated liveness check used by the container health check.</li>
          <li>Back up <code>/app/data</code> (or the PostgreSQL database): it holds users, decisions, outcomes, settings and the graph.</li>
          <li>Private repositories: an admin adds a read-only token for the git host under <em>Settings → Repository access</em> (for GitHub, a fine-grained token with Contents: read). Tokens are stored encrypted with <code>SECRETS_ENCRYPTION_KEY</code>, sent only to that host over HTTPS, and never shown again; if the key changes, save them again. Credentials in the URL itself are refused.</li>
        </ul>
      </Section>
    </DocPage>
  );
}
