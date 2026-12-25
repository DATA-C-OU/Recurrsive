/**
 * @module @recurrsive/tools
 *
 * What can be asked of a Recurrsive server, as tools: what is open and why,
 * where it is in the code, how a project moved, and the team's decisions. One
 * definition of each, for the agents that come through the Model Context
 * Protocol and for the assistant a person asks.
 *
 * @packageDocumentation
 */

import type { Tool, Toolbox, ToolRole } from './tools/define.js';
import { registerCodeTools } from './tools/code.js';
import { registerDecisionTools } from './tools/decisions.js';
import { registerExportTools } from './tools/export.js';
import { registerFindingTools } from './tools/findings.js';
import { registerProjectTools } from './tools/projects.js';
import { registerSearchTools } from './tools/search.js';
import { registerServerAnalysisTools } from './tools/server-analysis.js';
import { registerTimelineTools } from './tools/timeline.js';
import { registerWebhookTools } from './tools/webhooks.js';

/** Puts the tools that ask the server in a box: those of a role that may be there, every one when nothing is said. */
export function registerServerTools(whole: Toolbox, may: (role: ToolRole) => boolean = () => true): void {
  const box: Toolbox = { add: (tool) => { if (may(tool.nature.role ?? 'viewer')) whole.add(tool); } };
  registerProjectTools(box);
  registerDecisionTools(box);
  registerFindingTools(box);
  registerCodeTools(box);
  registerTimelineTools(box);
  registerSearchTools(box);
  registerExportTools(box);
  registerServerAnalysisTools(box);
  registerWebhookTools(box);
}

/** Every tool that asks the server. */
export function serverTools(): Tool[] {
  const tools: Tool[] = [];
  registerServerTools({ add: (tool) => void tools.push(tool) });
  return tools;
}

export * from './api.js';
export * from './connection.js';
export * from './server-types.js';
export * from './tools/define.js';
export * from './tools/result.js';
export { compareRuns } from './tools/timeline.js';
