/**
 * @module @recurrsive/mcp/tools/entity-explanation
 *
 * What `explain_entity` says about an entity of the knowledge graph: its
 * context (what it is and what it is connected to, each relationship with
 * its direction and the entity at its other end), then either the model's
 * explanation of that context, validated against it, or, with no model
 * configured, the context itself, saying so.
 *
 * @packageDocumentation
 */

import type { Entity } from '@recurrsive/core';
import { appendAll } from '@recurrsive/core';
import type { Neighborhood } from '@recurrsive/graph';

/** One relationship of the entity, as seen from it. */
interface Edge {
  direction: 'outgoing' | 'incoming';
  type: string;
  /** The entity at its other end, by name (its id when it is not among the neighbours). */
  other: string;
}

/** An entity's context: the lines given to the model, and its connections. */
export interface EntityContext {
  related: Entity[];
  edges: Edge[];
  /** What the model is given: the entity, its connections and relationships. */
  text: string;
}

/** The entity's context in its neighbourhood (one hop). */
export function entityContext(entity: Entity, neighbors: Neighborhood): EntityContext {
  const related = neighbors.entities.filter((e) => e.id !== entity.id);
  const edges: Edge[] = neighbors.relationships.map((rel) => {
    const outgoing = rel.source_id === entity.id;
    const otherId = outgoing ? rel.target_id : rel.source_id;
    return { direction: outgoing ? 'outgoing' : 'incoming', type: rel.type, other: related.find((e) => e.id === otherId)?.name ?? otherId };
  });
  const lines = [
    `Entity: ${entity.name}`,
    `Type: ${entity.type}`,
    `Qualified Name: ${entity.qualified_name}`,
    ...(entity.description ? [`Description: ${entity.description}`] : []),
    ...(entity.source_location?.file ? [`Location: ${entity.source_location.file}`] : []),
    ...(entity.properties && Object.keys(entity.properties).length > 0 ? [`Properties: ${JSON.stringify(entity.properties)}`] : []),
    ...(related.length > 0 ? ['', 'Related Entities:', ...related.map((r) => `- ${r.name} (${r.type})`)] : []),
    ...(edges.length > 0 ? ['', 'Relationships:', ...edges.map((e) => `- [${e.direction}] ${e.type} → ${e.other}`)] : []),
  ];
  return { related, edges, text: lines.join('\n') };
}

/** With no model configured: the entity and its graph context, saying no model wrote it. */
export function structuredExplanation(entity: Entity, context: EntityContext): string {
  const output = [
    `# Entity Explanation: ${entity.name}`,
    '',
    '> **Note:** LLM explanation unavailable — RECURRSIVE_LLM_API_KEY is not set. Providing structured context instead.',
    '',
    formatEntityDetail(entity),
    '',
  ];
  if (context.related.length > 0) {
    output.push('## Graph Context', '', `This ${entity.type} entity has ${context.related.length} direct connections in the knowledge graph:`, '');
    appendAll(output, context.edges.map((e) => `- **${e.direction}** \`${e.type}\` → ${e.other}`));
    output.push('');
  }
  return output.join('\n');
}

/** The model's explanation of the context, validated against it, with what it rests on. */
export async function modelExplanation(entity: Entity, context: EntityContext, apiKey: string): Promise<string> {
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
  const explanation = await explainEntity(context.text, adapter, { model });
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
