/**
 * Project facts → knowledge-graph entities and relationships.
 *
 * IDs are deterministic (UUIDv5 of kind + qualified name), so re-analyzing an
 * unchanged project yields identical IDs and the graph can be upserted and
 * diffed instead of wiped.
 */

import type { EndpointFact, Entity, EntityType, FileRole, ProjectFacts, Relationship, RelationType } from '@recurrsive/core';
import { ecosystemOf, stableId, routeName } from '@recurrsive/core';
import { bodiesChecked } from '@recurrsive/analyzers';
import type { Answer } from '@recurrsive/analyzers';

export interface GraphData {
  entities: Entity[];
  relationships: Relationship[];
}

export function entityId(type: EntityType, qualifiedName: string): string {
  return stableId(type, qualifiedName);
}

/**
 * The graph of a project's facts, built one kind of fact at a time. An entity
 * or a relationship named twice is one: IDs are derived from what they name.
 */
class GraphBuilder {
  private readonly entities = new Map<string, Entity>();
  private readonly relationships = new Map<string, Relationship>();
  private readonly source: string;
  private readonly repo: string;
  /** What each file is to the project, by path: everything found in a file carries it. */
  private readonly roles: ReadonlyMap<string, FileRole>;
  /** File IDs by path; they are also referenced by evidence: stableId('file', path). */
  private readonly fileIds = new Map<string, string>();

  constructor(private readonly facts: ProjectFacts, private readonly now: string) {
    this.source = `engine:${facts.name}`;
    this.roles = new Map(facts.files.map((f) => [f.path, f.role]));
    this.repo = this.entity('repository', facts.name, facts.name, {
      root: facts.root, commit: facts.commit, languages: facts.languages, frameworks: facts.frameworks, ai_providers: facts.aiProviders,
      files: facts.stats.files, source_files: facts.stats.sourceFiles, test_files: facts.stats.testFiles, source_lines: facts.stats.sourceLines,
    });
  }

  build(): GraphData {
    this.files();
    this.packages();
    this.symbols();
    this.imports();
    this.endpoints();
    this.models();
    this.docs();
    this.pipelines();
    this.containers();
    return { entities: [...this.entities.values()], relationships: [...this.relationships.values()] };
  }

  private entity(type: EntityType, qualified: string, name: string, properties: Record<string, unknown>, extra: Partial<Entity> = {}): string {
    const id = entityId(type, qualified);
    if (!this.entities.has(id)) {
      const { now, source } = this;
      const role = extra.source_location?.file === undefined ? undefined : this.roles.get(extra.source_location.file);
      this.entities.set(id, {
        id, type, name, qualified_name: qualified, source, properties: { ...properties, ...(role ? { role } : {}) }, tags: [], created_at: now, updated_at: now, last_seen_at: now, ...extra,
      });
    }
    return id;
  }

  private relate(type: RelationType, from: string, to: string, properties: Record<string, unknown> = {}): void {
    if (from === to) return;
    const id = stableId('rel', type, from, to);
    if (!this.relationships.has(id)) {
      const { now, source } = this;
      this.relationships.set(id, { id, type, source_id: from, target_id: to, properties, confidence: 1, source, created_at: now, updated_at: now });
    }
  }

  /** A dependency, the same entity whoever names it. */
  private dependency(ecosystem: string, name: string): string {
    return this.entity('dependency', `${ecosystem}:${name}`, name, { ecosystem });
  }

  private files(): void {
    for (const f of this.facts.files) {
      if (f.role === 'asset' || f.role === 'vendored' || f.role === 'generated') continue;
      const id = this.entity('file', f.path, f.path.split('/').pop() ?? f.path, {
        path: f.path, language: f.language, lines: f.lines, bytes: f.bytes, hash: f.hash, package_dir: f.packageDir,
      }, { source_location: { file: f.path } });
      this.fileIds.set(f.path, id);
      this.relate('contains', this.repo, id);
    }
  }

  private packages(): void {
    for (const p of this.facts.packages) {
      const id = this.entity('module', p.manifest, p.name ?? p.dir ?? p.manifest, {
        manifest: p.manifest, dir: p.dir, ecosystem: p.ecosystem, version: p.version, private: p.private, lockfile: p.lockfile,
        workspace_root: p.isWorkspaceRoot, dependency_count: Object.keys(p.dependencies).length,
      }, { source_location: { file: p.manifest } });
      this.relate('contains', this.repo, id);
      for (const [dep, range] of Object.entries(p.dependencies)) this.relate('depends_on', id, this.dependency(p.ecosystem, dep), { range, scope: 'runtime' });
      for (const [dep, range] of Object.entries(p.devDependencies)) this.relate('depends_on', id, this.dependency(p.ecosystem, dep), { range, scope: 'dev' });
    }
  }

  private symbols(): void {
    for (const s of this.facts.symbols) {
      if (s.kind === 'interface' || s.kind === 'type') continue;
      const fileId = this.fileIds.get(s.loc.file);
      if (!fileId) continue;
      const id = this.entity(s.kind === 'class' ? 'class' : 'function', s.qualifiedName, s.name, {
        kind: s.kind, exported: s.exported, async: s.async, lines: s.lineCount, complexity: s.complexity, parameters: s.parameterCount,
      }, { source_location: { file: s.loc.file, start_line: s.loc.line, end_line: s.loc.endLine } });
      this.relate('contains', fileId, id);
    }
  }

  private imports(): void {
    const languageOf = new Map(this.facts.files.map((f) => [f.path, f.language]));
    for (const imp of this.facts.imports) {
      const from = this.fileIds.get(imp.file);
      if (!from || imp.typeOnly) continue;
      if (imp.kind === 'relative') {
        const to = imp.resolved ? this.fileIds.get(imp.resolved) : undefined;
        if (to) this.relate('imports', from, to, { dynamic: imp.dynamic });
      } else if ((imp.kind === 'package' || imp.kind === 'workspace') && imp.packageName) {
        this.relate('imports', from, this.dependency(ecosystemOf(languageOf.get(imp.file) ?? '') ?? 'npm', imp.packageName));
      }
    }
  }

  private endpoints(): void {
    const checked = bodiesChecked(this.facts);
    for (const e of this.facts.endpoints) {
      const answer = checked.get(e);
      const id = this.entity('endpoint', `${e.method} ${e.path} @ ${e.loc.file}:${e.loc.line}`, routeName(e), {
        method: e.method, path: e.path, framework: e.framework, reads_body: e.readsBody,
        ...(answer ? { body_checked: SAID[answer] } : {}), ...passedNames(e),
        ...(e.version ? { version: e.version } : {}),
      }, { source_location: { file: e.loc.file, start_line: e.loc.line } });
      const fileId = this.fileIds.get(e.loc.file);
      if (fileId) this.relate('contains', fileId, id);
    }
  }

  private models(): void {
    for (const c of this.facts.llmCalls) {
      const model = this.entity('model', `${c.provider}:${c.model ?? '(runtime)'}`, c.model ?? `${c.provider} (model chosen at runtime)`, { provider: c.provider, model: c.model });
      const fileId = this.fileIds.get(c.loc.file);
      if (!fileId) continue;
      this.relate('uses_model', fileId, model, {
        api: c.api, line: c.loc.line, max_tokens: c.maxTokens, timeout: c.timeout, stream: c.stream, tools: c.usesTools,
      });
    }
  }

  private docs(): void {
    for (const d of this.facts.docs) {
      const fileId = this.fileIds.get(d.path);
      const id = this.entity(d.kind === 'adr' ? 'adr' : 'document', `${d.kind}:${d.path}`, d.path, { kind: d.kind }, { source_location: { file: d.path } });
      this.relate('contains', this.repo, id);
      if (fileId) this.relate('references', id, fileId);
    }
  }

  private pipelines(): void {
    for (const c of this.facts.ci) {
      const id = this.entity('pipeline', c.path, c.path, {
        provider: c.provider, jobs: c.jobs, runs_tests: c.runsTests, runs_lint: c.runsLint, runs_typecheck: c.runsTypecheck,
      }, { source_location: { file: c.path } });
      this.relate('contains', this.repo, id);
    }
  }

  private containers(): void {
    for (const c of this.facts.containers) {
      const id = this.entity('infrastructure_resource', c.path, c.path, {
        kind: 'container_image', base_images: c.baseImages.map((b) => b.image), non_root: c.nonRootUser, healthcheck: c.healthcheck,
      }, { source_location: { file: c.path } });
      this.relate('contains', this.repo, id);
    }
  }
}

/** An answer as a reader of the graph is given it. */
const SAID: Readonly<Record<Answer, string>> = { yes: 'yes', no: 'no', unknown: 'not known' };

/** What a request passes through on every way to a route, by name, in order; nothing of what has none, or may not run there. */
function passedNames(e: EndpointFact): { passes_through?: string[] } {
  const [first, ...others] = (e.passes ?? []).map((way) => way.flatMap((step) => (step.name !== '' && !step.maybe ? [step.name] : [])));
  const names = [...new Set((first ?? []).filter((name) => others.every((way) => way.includes(name))))];
  return names.length > 0 ? { passes_through: names } : {};
}

/** The knowledge graph of a project's facts. Deterministic: the same facts give the same graph. */
export function factsToGraph(facts: ProjectFacts, now: string): GraphData {
  return new GraphBuilder(facts, now).build();
}
