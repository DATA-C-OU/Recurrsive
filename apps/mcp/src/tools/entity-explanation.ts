/**
 * @module @recurrsive/mcp/tools/entity-explanation
 *
 * What `explain_entity` says about an entity of the knowledge graph: its
 * context (what it is and what it is connected to: its own relationships, a
 * kind at a time, each with how many there are and the first of them), then
 * either the model's explanation of that context, validated against it, or,
 * with no model configured, the context itself, saying so.
 *
 * @packageDocumentation
 */

import type { Entity } from '@recurrsive/core';
import type { ConnectionGroup } from '@recurrsive/graph';
import { connectionLines } from './connections.js';

/** Connections of each kind given to the model: enough to say what the entity is for, whatever their number. */
export const EXPLAINED_CONNECTIONS = 30;

/** What the model is given: the entity and its connections. */
export function entityContext(entity: Entity, connections: readonly ConnectionGroup[]): string {
  return [
    `Entity: ${entity.name}`,
    `Type: ${entity.type}`,
    `Qualified Name: ${entity.qualified_name}`,
    ...(entity.description ? [`Description: ${entity.description}`] : []),
    ...(entity.source_location?.file ? [`Location: ${entity.source_location.file}`] : []),
    ...(entity.properties && Object.keys(entity.properties).length > 0 ? [`Properties: ${JSON.stringify(entity.properties)}`] : []),
    ...(connections.length > 0 ? ['', 'Connections:', ...connectionLines(entity, connections)] : []),
  ].join('\n');
}

/** What is known without the model: the entity and its graph context, saying why no model wrote it. */
export function structuredExplanation(entity: Entity, connections: readonly ConnectionGroup[], why = 'RECURRSIVE_LLM_API_KEY is not set'): string {
  return [
    `# Entity Explanation: ${entity.name}`,
    '',
    `> **Note:** LLM explanation unavailable — ${why}. Providing structured context instead.`,
    '',
    formatEntityDetail(entity),
    '',
    ...(connections.length > 0 ? ['## Graph Context', '', ...connectionLines(entity, connections), ''] : []),
  ].join('\n');
}

/** The model's explanation of the context, validated against it, with what it rests on. */
export async function modelExplanation(entity: Entity, connections: readonly ConnectionGroup[], apiKey: string): Promise<string> {
  const { createLLMAdapter, defaultLLMModel, explainEntity } = await import('@recurrsive/reasoning');
  const provider = process.env['RECURRSIVE_LLM_PROVIDER'] ?? 'anthropic';
  const model = process.env['RECURRSIVE_LLM_MODEL'] || defaultLLMModel(provider);
  const adapter = createLLMAdapter({
    llm_provider: provider,
    llm_model: model,
    llm_api_key: apiKey,
    ...(process.env['RECURRSIVE_LLM_BASE_URL'] ? { llm_base_url: process.env['RECURRSIVE_LLM_BASE_URL'] } : {}),
    temperature: 0.2, // OpenAI-compatible providers only
  });
  const explanation = await explainEntity(entityContext(entity, connections), adapter, { model });
  return [
    `# Entity Explanation: ${entity.name}`,
    '',
    formatEntityDetail(entity),
    '',
    '## Explanation',
    '',
    explanation.summary,
    '',
    ...(explanation.responsibilities.length ? ['### Responsibilities', '', ...explanation.responsibilities.map((r) => `- ${r}`), ''] : []),
    ...(explanation.risks.length ? ['### Risks', '', ...explanation.risks.map((r) => `- ${r}`), ''] : []),
    `_Written by ${explanation.model} from the knowledge-graph context above; validated against it._`,
  ].join('\n');
}

/**
 * Format an entity into a detailed markdown block.
 *
 * @param entity - The entity to format.
 * @returns Multi-line markdown string.
 */
export function formatEntityDetail(entity: Entity): string {
  const lines = [
    `## ${entity.name}`,
    '',
    `- **ID:** ${entity.id}`,
    `- **Type:** ${entity.type}`,
    `- **Qualified Name:** ${entity.qualified_name}`,
  ];

  if (entity.description) {
    lines.push(`- **Description:** ${entity.description}`);
  }

  if (entity.source_location?.file) {
    const loc = entity.source_location;
    const lineRange = loc.start_line
      ? `:${loc.start_line}${loc.end_line ? `-${loc.end_line}` : ''}`
      : '';
    lines.push(`- **Location:** \`${loc.file}${lineRange}\``);
  }

  lines.push(
    `- **Source:** ${entity.source}`,
    `- **Tags:** ${entity.tags.join(', ') || 'none'}`,
  );

  // Show entity properties
  if (entity.properties && Object.keys(entity.properties).length > 0) {
    lines.push('', '### Properties', '');
    for (const [key, value] of Object.entries(entity.properties)) {
      lines.push(`- **${key}:** ${JSON.stringify(value)}`);
    }
  }

  return lines.join('\n');
}
