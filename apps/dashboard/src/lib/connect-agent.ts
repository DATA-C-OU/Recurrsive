/**
 * @module Connecting an agent
 *
 * How each coding agent is given this server's address, in the words of its
 * own documentation. The address is all of it: the agent opens the dashboard
 * and asks its person.
 */

import { PRODUCT } from '@/lib/product';

export interface AgentKind {
  key: string;
  name: string;
  /** Where it goes: a terminal, or a file of the agent's. */
  where: string;
  /** What goes there. */
  text: (address: string) => string;
  /** The address that opens it with the server filled in, for its person to agree to, where it has one. */
  opens?: (address: string) => string;
  /** What is left to do then. */
  then: string;
}

const json = (server: object): string => JSON.stringify({ mcpServers: { [PRODUCT.id]: server } }, null, 2);

export const AGENT_KINDS: readonly AgentKind[] = [
  {
    // https://code.claude.com/docs/en/mcp
    key: 'claude-code', name: 'Claude Code', where: 'In a terminal',
    text: (address) => `claude mcp add --transport http ${PRODUCT.id} ${address}`,
    then: `Then, in Claude Code, type /mcp, choose ${PRODUCT.id} and sign in.`,
  },
  {
    // https://docs.grok.com/build/agents-window/mcp, where Cursor's own page leads
    key: 'cursor', name: 'Cursor', where: 'In .cursor/mcp.json of the repository, or ~/.cursor/mcp.json for all of them',
    text: (url) => json({ url }),
    // https://docs.grok.com/build/agents-window/mcp/install-links: what mcp.json says of the server, as base64
    opens: (url) => `cursor://anysphere.cursor-deeplink/mcp/install?name=${PRODUCT.id}&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`,
    then: 'Then sign in where Cursor lists its MCP servers.',
  },
  {
    // https://code.visualstudio.com/docs/agents/reference/mcp-configuration
    key: 'vs-code', name: 'VS Code', where: 'In .mcp.json of the repository',
    text: (url) => json({ type: 'http', url }),
    // https://code.visualstudio.com/api/extension-guides/ai/mcp
    opens: (url) => `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: PRODUCT.id, type: 'http', url }))}`,
    then: 'Then start the server where VS Code lists it, and sign in.',
  },
  {
    // https://learn.chatgpt.com/docs/extend/mcp
    key: 'codex', name: 'Codex', where: 'In ~/.codex/config.toml',
    text: (url) => `[mcp_servers.${PRODUCT.id}]\nurl = "${url}"`,
    then: `Then, in a terminal: codex mcp login ${PRODUCT.id}`,
  },
  {
    key: 'other', name: 'Another', where: 'Wherever it takes the address of an MCP server (Streamable HTTP)',
    text: (address) => address,
    then: 'It asks you to sign in when it connects. One that cannot takes an API key as a bearer token: see Your account.',
  },
];
