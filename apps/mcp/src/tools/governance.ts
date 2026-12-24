/**
 * @module @recurrsive/mcp/tools/governance
 *
 * MCP tool definitions for the gate. Local: they work on the analysis run
 * in this process by `analyze_project`.
 *
 * - `what_next`: what to do now, and why
 * - `check_gate`: whether the project passes its gate as it stands
 * - `check_change`: what a change does, against the branch it started from
 *
 * @packageDocumentation
 */

import * as path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { analyzeChange, describeGateRules, describeGateVerdict, userFactCacheFile, type SideAnalysis } from '@recurrsive/engine';
import { state } from '../state.js';
import { errorResult, jsonResult, noAnalysisResult } from './result.js';
import { defineTool, onThisMachine } from './define.js';

// ---------------------------------------------------------------------------
// Tool Registration
// ---------------------------------------------------------------------------

/**
 * Register all governance tools with the MCP server.
 *
 * @param server - The MCP server instance to register tools on.
 */
export function registerGovernanceTools(server: McpServer): void {
  // ── what_next ──────────────────────────────────────────────────────────

  defineTool(
    server,
    'what_next',
    onThisMachine(),
    'What to do now in the analyzed project, and why: `next` is the one thing to do next (what a person or an agent should start with), ' +
    'and `sections` holds every opportunity that asks something, each once, in the first section it fits: came back after a verified fix, ' +
    'fails the gate, needs a decision, accepted, waiting for an analysis; then what is for information, what the latest analysis found fixed, and what is gone ' +
    'without anything showing a fix. Each item says why it stands there, what it asks for (`action`: decide, fix or analyze) and the first ' +
    'place it was found in. Read the code of one with get_opportunity_detail. The same answer as `recurrsive next` and the dashboard\'s Overview.',
    {},
    async () => (state.isInitialized() ? jsonResult(state.inbox()) : noAnalysisResult()),
  );

  // ── check_gate ─────────────────────────────────────────────────────────

  defineTool(
    server,
    'check_gate',
    onThisMachine(),
    'Whether the analyzed project passes its gate as it stands: the verdict `recurrsive analyze --gate` exits with. ' +
    'An open opportunity at or above the failing threshold fails it, one at or above the warning threshold warns; ' +
    'the thresholds are the project\'s own (gate in its .recurrsive/config.json) or the defaults (fail on high, warn on medium). ' +
    'Lists what fails it and what warns, each with what judged it. A fix the next analysis checks clears it, or a suppression written in the repository with its reason; ' +
    'a decision `recurrsive opportunities` recorded in the project\'s directory counts here as it does for `recurrsive gate`.',
    {},
    async () => {
      if (!state.isInitialized()) return noAnalysisResult();
      const verdict = state.gateVerdict();
      return jsonResult({ summary: describeGateVerdict(verdict), rules_summary: describeGateRules(verdict.in_force), ...verdict });
    },
  );

  // ── check_change ───────────────────────────────────────────────────────

  // A base commit analyzed by the same rules gives the same findings: kept for the session, so asking again after an edit analyzes only the working tree
  const bases = new Map<string, SideAnalysis>();
  defineTool(
    server,
    'check_change',
    onThisMachine(),
    'What the working tree\'s change does against its base, before it lands: the findings it introduces (a new one, more places of one, or a place made more severe, such as a new route into an old command; each judged by the project\'s gate: ' +
    'fails or warns, with the code at the places the change wrote or leads a request to, and how to fix it), fixes and suppresses, as `recurrsive change` says it. Ask it after editing code to learn whether the edit fixed ' +
    'what it meant to and introduced nothing the gate fails on; the verdict is "pass" or "fail". The base is a branch, tag or commit ' +
    '(default: where HEAD leaves the default branch); rules that read the git history are not judged on a change. A finding its rule ' +
    'could no longer judge is said apart, never counted as fixed.',
    {
      path: z.string().optional().describe('A directory in a git repository (default: the analyzed project)'),
      base: z.string().optional().describe('Branch, tag or commit to judge the change against'),
    },
    async ({ path: dir, base }) => {
      const root = dir ?? (state.isInitialized() ? state.getProjectPath() : undefined);
      if (!root) {
        return errorResult('Give the path of the repository to judge (no project is analyzed in this session).');
      }
      try {
        const report = await analyzeChange(path.resolve(root), {
          ...(base ? { base } : {}),
          analyze: { factCacheFile: userFactCacheFile(path.resolve(root)) },
          cache: { read: async (key) => bases.get(key), write: async (key, value) => void bases.set(key, value) },
        });
        return jsonResult(report);
      } catch (err) {
        return errorResult(`The change could not be judged: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  );
}
