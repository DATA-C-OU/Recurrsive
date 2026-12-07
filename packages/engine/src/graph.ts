/**
 * Project facts → knowledge-graph entities and relationships.
 *
 * IDs are deterministic (UUIDv5 of kind + qualified name), so re-analysing an
 * unchanged project yields identical IDs and the graph can be upserted and
 * diffed instead of wiped.
 */

import type { Entity, EntityType, ProjectFacts, Relationship, RelationType } from '@recurrsive/core';
import { stableId } from '@recurrsive/core';

export interface GraphData {
  entities: Entity[];
  relationships: Relationship[];
}

export function entityId(type: EntityType, qualifiedName: string): string {
  return stableId(type, qualifiedName);
}

export function factsToGraph(facts: ProjectFacts, now: string): GraphData {
  const entities = new Map<string, Entity>();
  const relationships = new Map<string, Relationship>();
  const source = `engine:${facts.name}`;

  const entity = (type: EntityType, qualified: string, name: string, properties: Record<string, unknown>, extra: Partial<Entity> = {}): string => {
    const id = entityId(type, qualified);
    if (!entities.has(id)) {
      entities.set(id, {
        id, type, name, qualified_name: qualified, source, properties, tags: [], created_at: now, updated_at: now, last_seen_at: now, ...extra,
      });
    }
    return id;
  };
  const relate = (type: RelationType, from: string, to: string, properties: Record<string, unknown> = {}): void => {
    if (from === to) return;
    const id = stableId('rel', type, from, to);
    if (!relationships.has(id)) {
      relationships.set(id, { id, type, source_id: from, target_id: to, properties, confidence: 1, source, created_at: now, updated_at: now });
    }
  };

  const repo = entity('repository', facts.name, facts.name, {
    root: facts.root, commit: facts.commit, languages: facts.languages, frameworks: facts.frameworks, ai_providers: facts.aiProviders,
    files: facts.stats.files, source_files: facts.stats.sourceFiles, test_files: facts.stats.testFiles, source_lines: facts.stats.sourceLines,
  });

  const fileIds = new Map<string, string>();
  for (const f of facts.files) {
    if (f.role === 'asset' || f.role === 'vendored' || f.role === 'generated') continue;
    const id = entity('file', f.path, f.path.split('/').pop() ?? f.path, {
      path: f.path, language: f.language, role: f.role, lines: f.lines, bytes: f.bytes, hash: f.hash, package_dir: f.packageDir,
    }, { source_location: { file: f.path } });
    // file IDs are also referenced by evidence: stableId('file', path)
    fileIds.set(f.path, id);
    relate('contains', repo, id);
  }

  for (const p of facts.packages) {
    const id = entity('module', p.manifest, p.name ?? p.dir ?? p.manifest, {
      manifest: p.manifest, dir: p.dir, ecosystem: p.ecosystem, version: p.version, private: p.private, lockfile: p.lockfile,
      workspace_root: p.isWorkspaceRoot, dependency_count: Object.keys(p.dependencies).length,
    }, { source_location: { file: p.manifest } });
    relate('contains', repo, id);
    for (const [dep, range] of Object.entries(p.dependencies)) {
      relate('depends_on', id, entity('dependency', `${p.ecosystem}:${dep}`, dep, { ecosystem: p.ecosystem }), { range, scope: 'runtime' });
    }
    for (const [dep, range] of Object.entries(p.devDependencies)) {
      relate('depends_on', id, entity('dependency', `${p.ecosystem}:${dep}`, dep, { ecosystem: p.ecosystem }), { range, scope: 'dev' });
    }
  }

  for (const s of facts.symbols) {
    if (s.kind === 'interface' || s.kind === 'type') continue;
    const fileId = fileIds.get(s.loc.file);
    if (!fileId) continue;
    const id = entity(s.kind === 'class' ? 'class' : 'function', s.qualifiedName, s.name, {
      kind: s.kind, exported: s.exported, async: s.async, lines: s.lineCount, complexity: s.complexity, parameters: s.parameterCount,
    }, { source_location: { file: s.loc.file, start_line: s.loc.line, end_line: s.loc.endLine } });
    relate('contains', fileId, id);
  }

  for (const imp of facts.imports) {
    const from = fileIds.get(imp.file);
    if (!from || imp.typeOnly) continue;
    if (imp.kind === 'relative' && imp.resolved) {
      const to = fileIds.get(imp.resolved);
      if (to) relate('imports', from, to, { dynamic: imp.dynamic });
    } else if ((imp.kind === 'package' || imp.kind === 'workspace') && imp.packageName) {
      const eco = facts.files.find((f) => f.path === imp.file)?.language === 'python' ? 'pypi' : 'npm';
      relate('imports', from, entity('dependency', `${eco}:${imp.packageName}`, imp.packageName, { ecosystem: eco }));
    }
  }

  for (const e of facts.endpoints) {
    const id = entity('endpoint', `${e.method} ${e.path} @ ${e.loc.file}:${e.loc.line}`, `${e.method} ${e.path}`, {
      method: e.method, path: e.path, framework: e.framework, has_validation: e.hasValidation, reads_body: e.readsBody,
    }, { source_location: { file: e.loc.file, start_line: e.loc.line } });
    const fileId = fileIds.get(e.loc.file);
    if (fileId) relate('contains', fileId, id);
  }

  for (const c of facts.llmCalls) {
    const model = entity('model', `${c.provider}:${c.model ?? '(runtime)'}`, c.model ?? `${c.provider} (model chosen at runtime)`, { provider: c.provider, model: c.model });
    const fileId = fileIds.get(c.loc.file);
    if (fileId) {
      relate('uses_model', fileId, model, {
        api: c.api, line: c.loc.line, max_tokens: c.maxTokens, timeout: c.timeout, stream: c.stream, tools: c.usesTools,
      });
    }
  }

  for (const d of facts.docs) {
    const fileId = fileIds.get(d.path);
    const id = entity(d.kind === 'adr' ? 'adr' : 'document', `${d.kind}:${d.path}`, d.path, { kind: d.kind }, { source_location: { file: d.path } });
    relate('contains', repo, id);
    if (fileId) relate('references', id, fileId);
  }

  for (const c of facts.ci) {
    const id = entity('pipeline', c.path, c.path, {
      provider: c.provider, jobs: c.jobs, runs_tests: c.runsTests, runs_lint: c.runsLint, runs_typecheck: c.runsTypecheck,
    }, { source_location: { file: c.path } });
    relate('contains', repo, id);
  }

  for (const c of facts.containers) {
    const id = entity('infrastructure_resource', c.path, c.path, {
      kind: 'container_image', base_images: c.baseImages.map((b) => b.image), non_root: c.nonRootUser, healthcheck: c.healthcheck,
    }, { source_location: { file: c.path } });
    relate('contains', repo, id);
  }

  return { entities: [...entities.values()], relationships: [...relationships.values()] };
}
