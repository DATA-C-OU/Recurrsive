/**
 * @module @recurrsive/engine
 *
 * The single analysis pipeline: inventory → AST fact extraction → typed
 * {@link ProjectFacts}. Shared by the CLI, MCP server and API server.
 */

export { extractFacts, fileRoleIndex, packageFor } from './facts.js';
export type { ExtractOptions } from './facts.js';
export { inventory, languageOf, roleOf, gitHead, MAX_PARSE_BYTES } from './inventory.js';
export type { InventoryEntry } from './inventory.js';
export { extractTypeScript, packageNameOf } from './extract/typescript.js';
export { extractPython } from './extract/python.js';
export { scanSecrets } from './extract/secrets.js';
export { analyzeProject, InMemoryGraph } from './pipeline.js';
export type { AnalyzeOptions, AnalysisRun, PipelineStage } from './pipeline.js';
export { factsToGraph, entityId } from './graph.js';
export type { GraphData } from './graph.js';
