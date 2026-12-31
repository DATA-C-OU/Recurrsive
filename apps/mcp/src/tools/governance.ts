/**
 * @module mcp/tools/governance
 *
 * MCP tool definitions for the gate. Local: they work on the analysis run
 * in this process by `analyze_here`.
 *
 * - `what_next_here`: what to do now, and why
 * - `check_gate_here`: whether the project passes its gate as it stands
 * - `check_change_here`: what a change does, against the branch it started from
 *
 * @packageDocumentation
 */

import * as path from 'node:path';
import { z } from 'zod';
import { analyzeChange, describeGateRules, describeGateVerdict, userFactCacheFile, type SideAnalysis } from '#engine';
import { state } from '../state.js';
import { defineTool, errorResult, jsonResult, onThisMachine, type Toolbox } from '#tools';
import { fromAnalysis, notAnalyzed } from './result.js';
import { PRODUCT } from '#core';

// ---------------------------------------------------------------------------
// Tool Registration
// ---------------------------------------------------------------------------

/**
 * Register all governance tools with the MCP server.
 *
 * @param box - Where they are put.
 */
export function registerGovernanceTools(box: Toolbox): void {
  // ── what_next_here ──────────────────────────────────────────────────────────

  defineTool(
    box,
    'what_next_here',
    onThisMachine(),
    'What to do now in the analyzed project, and why: `next` is the one thing to do next (what a person or an agent should start with), ' +
    'and `sections` holds every opportunity that asks something, each once, in the first section it fits: came back after a verified fix, ' +
    'fails the gate, needs a decision, accepted, waiting for an analysis; then what is for information, what the latest analysis found fixed, and what is gone ' +
    'without anything showing a fix. Each item says why it stands there, what it asks for (`action`: decide, fix or analyze) and the first ' +
    `place it was found in. Read the code of one with get_opportunity_here. The same answer as \`${PRODUCT.command} next\` and the dashboard's Overview.`,
    {},
    fromAnalysis(() => jsonResult(state.inbox())),
  );

  // ── check_gate_here ─────────────────────────────────────────────────────────

  defineTool(
    box,
    'check_gate_here',
    onThisMachine(),
    `Whether the analyzed project passes its gate as it stands: the verdict \`${PRODUCT.command} analyze --gate\` exits with. ` +
    'What the code added to an open opportunity since it was first found fails it at one severity, an open opportunity as it stands at another, and one at or above the warning threshold warns; ' +
    `the thresholds are the project's own (gate in its ${PRODUCT.folder}/config.json) or the defaults (fail on what was added at high and on anything critical, warn on medium). ` +
    'Lists what fails it, what it holds where it is (there when first found: it fails once the code adds to it) and what warns, each with what judged it. A fix the next analysis checks clears it, or a suppression written in the repository with its reason; ' +
    `a decision \`${PRODUCT.command} opportunities\` recorded in the project's directory counts here as it does for \`${PRODUCT.command} gate\`.`,
    {},
    fromAnalysis(() => {
      const verdict = state.gateVerdict();
      return jsonResult({ summary: describeGateVerdict(verdict), rules_summary: describeGateRules(verdict.in_force), ...verdict });
    }),
  );

  // ── check_change_here ───────────────────────────────────────────────────────

  // A base commit analyzed by the same rules gives the same findings: kept for the session, so asking again after an edit analyzes only the working tree
  const bases = new Map<string, SideAnalysis>();
  defineTool(
    box,
    'check_change_here',
    onThisMachine(),
    'What the working tree\'s change does against its base, before it lands: the findings it introduces (a new one, more places of one, or a place made more severe, such as a new route into an old command; each judged by the project\'s gate: ' +
    `fails or warns, with the code at the places the change wrote or leads a request to, and how to fix it), fixes and suppresses, as \`${PRODUCT.command} change\` says it. Ask it after editing code to learn whether the edit fixed ` +
    'what it meant to and introduced nothing the gate fails on; the verdict is "pass" or "fail". The base is a branch, tag or commit ' +
    '(default: where HEAD leaves the default branch); rules that read the git history are not judged on a change. A finding its rule ' +
    'could no longer judge is said apart, never counted as fixed.',
    {
      path: z.string().optional().describe('A directory in a git repository (default: the one analyzed before in this session, or the repository you are in)'),
      base: z.string().optional().describe('Branch, tag or commit to judge the change against'),
    },
    async ({ path: dir, base }) => {
      let root: string;
      try {
        root = dir === undefined ? state.directory() : path.resolve(dir);
      } catch (error) {
        return errorResult(notAnalyzed(error));
      }
      try {
        const report = await analyzeChange(root, {
          ...(base ? { base } : {}),
          analyze: { factCacheFile: userFactCacheFile(root) },
          cache: { read: async (key) => bases.get(key), write: async (key, value) => void bases.set(key, value) },
        });
        return jsonResult(report);
      } catch (err) {
        return errorResult(`The change could not be judged: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  );
}
