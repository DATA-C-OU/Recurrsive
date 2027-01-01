import Link from 'next/link';
import { Code, DocPage, Section, Table } from '@/components/DocPage';
import { Fields } from '@/components/Reference';
import { Inline } from '@/components/Result';
import { pageAt, pageMetadata } from '@/lib/pages';
import { MCP, type Tool } from '@/lib/references';
import { PRODUCT } from '@/lib/product';

export const metadata = pageMetadata('/docs/mcp');

const HERE = MCP.tools.filter((t) => t.where === 'this machine');
const ON_SERVER = MCP.tools.filter((t) => t.where === 'server');
const CHANGES = MCP.tools.filter((t) => t.does !== 'reads');

/** What a tool does to what it touches, for whoever decides whether to let an agent call it unasked. */
const DOES: Readonly<Record<string, string>> = { reads: 'Only reads.', writes: 'Changes something on the server.', removes: 'Can delete something on the server.' };

function ToolEntry({ tool: t }: { tool: Tool }) {
  return (
    <article id={t.name} className="entry">
      <h3><code>{t.name}</code></h3>
      <p><Inline text={t.says} /> <span className="needed">{DOES[t.does]}{t.role ? ` Needs the ${t.role} role.` : ''}</span></p>
      <Fields title="Argument" fields={t.takes} />
    </article>
  );
}

export default function McpPage() {
  return (
    <DocPage
      page={pageAt('/docs/mcp')}
      intro={
        <p>
          Give your coding agent the analysis. {PRODUCT.name} speaks the Model Context Protocol, in its newest version and the ones before. Your server does it itself: an
          agent needs its address, and asks you. A program beside your agent does it for the directories of your machine. Between them
          they have {MCP.tools.length} tools, {MCP.resources.length} resources and {MCP.prompts.length} prompts, all printed below
          from what they tell a client.
        </p>
      }
    >
      <Section title="Connect it to your server">
        <p>
          Nothing to install and no key to copy. <em>Agents</em>, in your dashboard, has the line for your agent with your own address in it: the address of
          the dashboard with <code>/mcp</code> after it. For Cursor and VS Code it has a button that opens the editor with the server filled in.
        </p>
        <Code label="Claude Code">{`claude mcp add --transport http ${PRODUCT.id} https://${PRODUCT.id}.example.com/mcp`}</Code>
        <p>
          Then type <code>/mcp</code> in Claude Code, choose {PRODUCT.id} and sign in. Your dashboard opens and asks what the agent may do: read; read and
          decide; or, for an admin, administer as well. It acts as you, up to that and never above your current role; it is only shown the tools it may use,
          and what it does is in the audit trail under your name and its own. You see your agents under <em>Agents</em>, and end one with a press.
        </p>
        <Code label="VS Code: .mcp.json">{`{
  "mcpServers": {
    "${PRODUCT.id}": { "type": "http", "url": "https://${PRODUCT.id}.example.com/mcp" }
  }
}`}</Code>
        <Code label="Cursor (Grok Build): .cursor/mcp.json">{`{
  "mcpServers": {
    "${PRODUCT.id}": { "url": "https://${PRODUCT.id}.example.com/mcp" }
  }
}`}</Code>
        <Code label={`Codex: .codex/config.toml, then codex mcp login ${PRODUCT.id}`}>{`[mcp_servers.${PRODUCT.id}]
url = "https://${PRODUCT.id}.example.com/mcp"`}</Code>
        <p>
          These files hold no secret, so a team can commit them. On a server with several projects, <code>?project=</code> and
          a project&apos;s slug after the address says which one is meant when nobody names one.
        </p>
      </Section>

      <Section title="Where nobody can sign in">
        <p>
          A pipeline, or a client that does not know how to ask, takes an API key from <em>Your account → API keys</em>, in <code>X-API-Key</code> or as a
          bearer token. The key acts as you, never above your current role.
        </p>
        <Code label="Claude Code, with a key">{`claude mcp add --transport http ${PRODUCT.id} https://${PRODUCT.id}.example.com/mcp \\
  --header "X-API-Key: <api key>"`}</Code>
      </Section>

      <Section title="Give it the directories of your machine">
        <p>
          To analyze code that is not pushed yet, and to ask whether an edit helped, the agent runs a program beside it, over standard
          input and output: the command line, <Link href="/docs/getting-started#install">installed with one line</Link>. It needs no server.
        </p>
        <Code label="Claude Code">{`claude mcp add ${PRODUCT.id} -- ${PRODUCT.command} mcp`}</Code>
        <Code label="The configuration of other clients">{`{
  "mcpServers": {
    "${PRODUCT.id}": { "command": "${PRODUCT.command}", "args": ["mcp"] }
  }
}`}</Code>
        <p>
          A program opened from a dock or a menu may not know your terminal&apos;s PATH. Where it does not find <code>{PRODUCT.command}</code>, give it the whole path: what <code>command -v {PRODUCT.command}</code> prints.
        </p>
        <p>
          Where you signed in with <code>{PRODUCT.command} login</code>, it asks your server too, as you: nothing to add to the lines above, and one of the two
          connections is enough. Without being told, it means the project of the repository it runs in, also when that was renamed or moved since you cloned it. It reads and decides; what administers a
          server is left out unless you give it a key made for that.
        </p>
        <Table
          head={['Variable', 'What it is for']}
          rows={[
            [<code key="v">{PRODUCT.setting('API_URL')}</code>, `The ${PRODUCT.name} server the tools of the second list ask, when it is not the one you signed in to.`],
            [<code key="v">{PRODUCT.setting('API_KEY')}</code>, 'An API key on it, in place of your sign-in: where nobody can sign in, or for the tools of an admin.'],
            [<code key="v">{PRODUCT.setting('PROJECT')}</code>, 'The project they are about when a call does not name one with project, by id or slug, when it is not the one of the repository.'],
            [<code key="v">{PRODUCT.setting('LLM_API_KEY')}</code>, `A language model’s key, for the two tools that can ask one: analyze_here with include_reasoning, and explain_entity_here. Without it they ask the one you chose with ${PRODUCT.command} model.`],
          ]}
        />
      </Section>

      <Section title="What to ask it">
        <p>
          &ldquo;What should I fix first here, and why?&rdquo; is enough: it is told how to work with the tools when it connects, and finds the project
          by the address of the repository it is in. Three jobs also start by name, as a command in most clients:
        </p>
        <ul>
          <li><code>fix</code> works what comes first, or the opportunity you name, to a fix that can be verified.</li>
          <li><code>brief</code> says in a few sentences where the project stands and the one thing to do next.</li>
          <li><code>review_change</code> reviews what you changed on your machine before you push it.</li>
        </ul>
      </Section>

      <Section title="What it may do unasked">
        <p>
          Every tool tells the client whether it only reads, changes something or can remove something, in the protocol&apos;s own
          annotations, so a client can run what only reads without asking you. {MCP.tools.length - CHANGES.length} of
          the {MCP.tools.length} only read. The others work on the server, as you: {CHANGES.map((t, i) => (
            <span key={t.name}>{i > 0 ? (i === CHANGES.length - 1 ? ' and ' : ', ') : ''}<code>{t.name}</code></span>
          ))}. A tool refuses an argument it does not take, by its name.
        </p>
      </Section>

      <Section title="Tools on your machine">
        <p>Only the program beside your agent has these. Their names end in <code>_here</code>: they work on the repository your agent is in. The first question analyzes it, and <code>analyze_here</code> does it again once the code has changed, or for another directory.</p>
        {HERE.map((t) => <ToolEntry key={t.name} tool={t} />)}
      </Section>

      <Section title={`Tools on your ${PRODUCT.name} server`}>
        <p>Both ways have these. When the server cannot be reached, refuses the key or has not analyzed anything yet, the tool says so and what to do.</p>
        {ON_SERVER.map((t) => <ToolEntry key={t.name} tool={t} />)}
      </Section>

      <Section title="Resources">
        <Table head={['Resource', 'What it holds']} rows={MCP.resources.map((r) => [<code key="u">{r.uri}</code>, <Inline key="s" text={r.says} />])} />
      </Section>

      <Section title="Prompts">
        {MCP.prompts.map((p) => (
          <article key={p.name} id={p.name} className="entry">
            <h3><code>{p.name}</code></h3>
            <p><Inline text={p.says} /></p>
            <Fields title="Argument" fields={p.takes} />
          </article>
        ))}
      </Section>
    </DocPage>
  );
}
