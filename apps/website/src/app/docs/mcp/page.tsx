import { Code, DocPage, Section, Table } from '@/components/DocPage';
import { Fields } from '@/components/Reference';
import { Inline } from '@/components/Result';
import { pageMetadata } from '@/lib/pages';
import { MCP, type Tool } from '@/lib/references';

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
      path="/docs/mcp"
      title="Give your coding agent the analysis"
      intro={
        <p>
          A Model Context Protocol server, over stdio, with {MCP.tools.length} tools, {MCP.resources.length} resources
          and {MCP.prompts.length} prompts. An agent reads the same list you do, asks whether each of its edits helped, and records what you
          decide. Everything below is printed from what the server tells a client.
        </p>
      }
    >
      <Section title="Set it up">
        <p>Build it as the command line is built, then name it to your agent. It analyzes directories of your machine, in its own process.</p>
        <Code label="Claude Code">{`claude mcp add recurrsive -- node /path/to/Recurrsive/apps/mcp/dist/bin.js`}</Code>
        <p>
          To let it read and change your Recurrsive server too, give it the server&apos;s address and your own API key,
          from <em>Your account → API keys</em>. The key acts as you, never above your current role.
        </p>
        <Code label="Claude Code, with a server">{`claude mcp add recurrsive \\
  -e RECURRSIVE_API_URL=https://recurrsive.example.com \\
  -e RECURRSIVE_API_KEY=<api key> \\
  -- node /path/to/Recurrsive/apps/mcp/dist/bin.js`}</Code>
        <p>Cursor, Claude Desktop and other clients take the same command in their configuration:</p>
        <Code label="The configuration of other clients">{`{
  "mcpServers": {
    "recurrsive": {
      "command": "node",
      "args": ["/path/to/Recurrsive/apps/mcp/dist/bin.js"],
      "env": { "RECURRSIVE_API_URL": "https://recurrsive.example.com", "RECURRSIVE_API_KEY": "<api key>" }
    }
  }
}`}</Code>
        <Table
          head={['Variable', 'What it is for']}
          rows={[
            [<code key="v">RECURRSIVE_API_URL</code>, 'The address of the Recurrsive server the tools of the second list ask.'],
            [<code key="v">RECURRSIVE_API_KEY</code>, 'Your API key on it.'],
            [<code key="v">RECURRSIVE_PROJECT</code>, 'The project they are about when a call does not name one with project, by id or slug.'],
            [<code key="v">RECURRSIVE_LLM_API_KEY</code>, 'A language model’s key, for the two tools that can ask one: analyze_project with include_reasoning, and explain_entity.'],
          ]}
        />
      </Section>

      <Section title="What to ask it">
        <p>
          &ldquo;Analyze this repository and fix what comes first&rdquo; is enough. The agent calls <code>analyze_project</code>,
          then <code>what_next</code>; works on the code; and asks <code>check_change</code> between two edits, which says what the edit
          introduced and what it fixed. The prompt <code>fix_opportunity</code> holds that loop, until the change passes.
        </p>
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
        <p>They run the engine in the server&apos;s own process, and read what its latest analysis found: <code>analyze_project</code> comes first.</p>
        {HERE.map((t) => <ToolEntry key={t.name} tool={t} />)}
      </Section>

      <Section title="Tools on your Recurrsive server">
        <p>When the server cannot be reached, refuses the key or has not analyzed anything yet, the tool says so and what to do.</p>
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
