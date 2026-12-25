/**
 * @module @recurrsive/tools/mcp
 *
 * A Recurrsive server over the Model Context Protocol: its tools and its
 * resources, as any MCP server offers them. The one on a person's machine
 * (apps/mcp) adds them to its own; the server offers them itself, at an
 * address, to whoever a key is of.
 *
 * @packageDocumentation
 */

import { McpServer } from '@modelcontextprotocol/server';
import { VERSION } from '@recurrsive/core';
import { serverTools } from '../index.js';
import type { ToolRole } from '../tools/define.js';
import { registerPrompts, WHICH_PROJECT } from './prompts.js';
import { registerAnalyticsResources } from './resources/analytics.js';
import { registerGovernanceResources } from './resources/governance.js';
import { registerPlatformResources } from './resources/platform.js';
import { registerProjectResources } from './resources/projects.js';
import { toolboxOf } from './toolbox.js';

export { ROLE, toolboxOf, WHERE } from './toolbox.js';
export { registerPrompts } from './prompts.js';
export { scoreChange } from './resources/analytics.js';

/** Puts what can be read of a server on an MCP server; what the admin role alone may read, only where it may be. */
export function registerServerResources(server: McpServer, may: (role: ToolRole) => boolean = () => true): void {
  if (may('admin')) registerGovernanceResources(server);
  registerAnalyticsResources(server);
  registerProjectResources(server);
  registerPlatformResources(server);
}

/** What an agent is told of a server it connects to, before it asks anything. */
export const INSTRUCTIONS = `Recurrsive analyzes code repositories: rules find problems with evidence, the findings of a rule are one opportunity, opportunities are ranked, people decide on them, and the next analysis verifies the fix.

To fix something: get_inbox says what to do next in a project and why; get_server_opportunity gives it case by case with the code at each place. Read the file before you change it: the excerpt is of the analyzed commit. Once the fix is pushed, start_analysis asks for the project again, get_analysis_status says when it is over, and the opportunity is then verified, or says what is left.
Before you change code you do not know: list_server_findings with its \`path\`, trace_server_entity for what depends on it, map_server_project for how the project is made.
A finding can be wrong. When the code shows that it is, say so to the person you work for; decide_opportunities records a decision in their name, and only a person's word makes one.
A server can hold several projects, and \`project\` names one in a call: ${WHICH_PROJECT.replaceAll('`', '')}.`;

/** What there is here does not change while somebody is connected, and nothing is said unasked. */
export const CAPABILITIES = { tools: { listChanged: false }, resources: { listChanged: false }, prompts: { listChanged: false } };

/** An MCP server that offers what somebody with these rights may ask of a Recurrsive server. */
export function createRemoteServer(may: (role: ToolRole) => boolean): McpServer {
  const server = new McpServer(
    { name: 'recurrsive', version: VERSION, description: 'A Recurrsive server: what to fix first in the repositories it analyzes, with the evidence, and the check that a fix landed.' },
    { instructions: INSTRUCTIONS, capabilities: CAPABILITIES },
  );
  const box = toolboxOf(server);
  for (const tool of serverTools()) if (may(tool.nature.role ?? 'viewer')) box.add(tool);
  registerServerResources(server, may);
  registerPrompts(server, { here: false, may });
  return server;
}
