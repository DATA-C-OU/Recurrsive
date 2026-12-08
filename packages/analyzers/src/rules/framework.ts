/**
 * Rule framework: rules are pure functions over {@link ProjectFacts}.
 *
 * Confidence is not a guess per finding. Each rule states the precision of
 * its detection method and the basis for it (e.g. "exact AST match"); that
 * precision is the finding's confidence, optionally adjusted by evidence the
 * rule observed (`RuleHit.confidence`). Finding IDs are deterministic, so the
 * same issue keeps its ID across runs and can be tracked to resolution.
 */

import type {
  Analyzer,
  AnalysisContext,
  Evidence,
  FactLocation,
  FileFact,
  FileRole,
  Finding,
  OpportunityCategory,
  PackageFact,
  ProjectFacts,
  Severity,
} from '@recurrsive/core';
import { stableId, nowISO, calibratedPrecision } from '@recurrsive/core';
import type { RuleFeedback } from '@recurrsive/core';

export interface RuleHit {
  /** Stable key that identifies this occurrence group across runs (e.g. a file path). */
  key: string;
  /** Specific message for this hit; the rule title is used for the headline. */
  message: string;
  locations: FactLocation[];
  /** Overrides the rule severity for this hit. */
  severity?: Severity;
  /**
   * How many problems this hit is, for the ranking (default: one per
   * location). A hit whose locations are parts of one problem says 1: an
   * import cycle is one cycle to break, however many imports form it.
   */
  problems?: number;
  /** Overrides the rule precision when the hit carries stronger/weaker evidence. */
  confidence?: number;
  /** Structured data shown with the evidence (counts, names, values). */
  data?: Record<string, unknown>;
}

export interface Rule {
  id: string;
  title: string;
  category: OpportunityCategory;
  severity: Severity;
  /** Probability that a hit is a true positive, from the detection method. */
  precision: number;
  /** How the precision was established / what the detection relies on. */
  basis: string;
  /** Why it matters. */
  rationale: string;
  /** What to do about it. */
  fix: string;
  /** Rough fix effort per occurrence, in hours, and a fixed overhead. */
  effort: { baseHours: number; perOccurrenceHours: number };
  /** Data that would allow the impact to be quantified. */
  quantifiableWith?: string[];
  check(facts: ProjectFacts, index: FactIndex): RuleHit[];
}

/** Precomputed lookups shared by all rules. */
export class FactIndex {
  readonly files: Map<string, FileFact>;
  readonly packagesByDir: Map<string, PackageFact>;

  constructor(readonly facts: ProjectFacts) {
    this.files = new Map(facts.files.map((f) => [f.path, f]));
    this.packagesByDir = new Map(facts.packages.filter((p) => p.ecosystem !== 'go').map((p) => [p.dir, p]));
  }

  role(file: string): FileRole | undefined {
    return this.files.get(file)?.role;
  }

  /** Product code: not tests, fixtures, scripts, generated or vendored files. */
  isProduct(file: string): boolean {
    return this.role(file) === 'source';
  }

  packageOf(file: string): PackageFact | undefined {
    const dir = this.files.get(file)?.packageDir;
    return dir !== undefined ? this.packagesByDir.get(dir) : undefined;
  }

  /** Every manifest from the file's package up to the repository root. */
  manifestChain(file: string): PackageFact[] {
    const out: PackageFact[] = [];
    let dir = this.files.get(file)?.packageDir;
    const parent = (d: string): string => (d.includes('/') ? d.slice(0, d.lastIndexOf('/')) : '');
    const seen = new Set<string>();
    while (dir !== undefined && !seen.has(dir)) {
      seen.add(dir);
      const p = this.packagesByDir.get(dir);
      if (p) out.push(p);
      if (dir === '') break;
      dir = parent(dir);
      // skip to the nearest directory that has a manifest
      while (dir !== '' && !this.packagesByDir.has(dir)) dir = parent(dir);
    }
    return out;
  }

  /** Browser-side package: depends on a UI framework and on no server framework. */
  isClientCode(file: string): boolean {
    const p = this.packageOf(file);
    if (!p) return /\.(tsx|jsx)$/.test(file);
    const deps = { ...p.dependencies, ...p.devDependencies };
    const ui = ['react', 'react-dom', 'vue', 'svelte', '@angular/core', 'solid-js', 'preact'].some((d) => d in deps);
    const server = ['fastify', 'express', 'hono', 'koa', '@nestjs/core', 'next', 'pg', 'postgres', '@prisma/client'].some((d) => d in deps);
    return ui && !server;
  }

  private endpointDirs?: Set<string>;

  /**
   * The file's package handles concurrent requests: it registers HTTP
   * endpoints, or depends on a server framework. Blocking calls only cost
   * throughput there (a CLI or build script has no concurrent callers).
   */
  servesRequests(file: string): boolean {
    const p = this.packageOf(file);
    if (!p) return true; // no manifest: cannot tell, assume it may serve requests
    this.endpointDirs ??= new Set(this.facts.endpoints.map((e) => this.files.get(e.loc.file)?.packageDir).filter((d): d is string => d !== undefined));
    if (this.endpointDirs.has(p.dir)) return true;
    const deps = Object.keys(p.dependencies).map((d) => d.toLowerCase());
    return deps.some((d) => SERVER_FRAMEWORKS.has(d) || d.startsWith('@remix-run/'));
  }
}

export const SERVER_FRAMEWORKS = new Set([
  // JavaScript / TypeScript
  'fastify', 'express', 'hono', 'koa', '@hapi/hapi', '@nestjs/core', 'next', 'restify', 'polka', 'h3', 'nitropack',
  '@sveltejs/kit', 'nuxt', '@apollo/server', 'graphql-yoga', 'ws', 'socket.io', '@trpc/server', 'elysia',
  // Python
  'fastapi', 'flask', 'django', 'starlette', 'aiohttp', 'sanic', 'tornado', 'quart', 'litestar', 'uvicorn', 'gunicorn',
]);

/** Group locations by file into one hit per file. */
export function perFile<T extends { loc: FactLocation }>(
  items: T[],
  message: (file: string, items: T[]) => string,
  extra?: (file: string, items: T[]) => Partial<RuleHit>,
): RuleHit[] {
  const byFile = new Map<string, T[]>();
  for (const it of items) byFile.set(it.loc.file, [...(byFile.get(it.loc.file) ?? []), it]);
  return [...byFile.entries()].map(([file, list]) => ({
    key: file,
    message: message(file, list),
    locations: list.map((x) => x.loc),
    ...(extra?.(file, list) ?? {}),
  }));
}

export const fileLoc = (file: string, line = 1): FactLocation => ({ file, line, column: 1 });

/**
 * A finding about a file as a whole: its first line to its last, so that
 * whoever reads the code there (a person, or the model that explains the
 * finding) is shown the file and not its first lines only.
 */
export const wholeFile = (file: string, lines: number | undefined): FactLocation =>
  lines && lines > 1 ? { file, line: 1, column: 1, endLine: lines } : fileLoc(file);

/** Where a manifest declares a dependency (its first line when the declaration could not be found). */
export const dependencyLoc = (p: { manifest: string; dependencyLines?: Record<string, number> }, dependency: string): FactLocation =>
  fileLoc(p.manifest, p.dependencyLines?.[dependency] ?? 1);

const MAX_EVIDENCE = 25;

export function hitToFinding(analyzerId: string, rule: Rule, hit: RuleHit, collectedAt: string): Finding {
  const confidence = Math.max(0, Math.min(1, hit.confidence ?? rule.precision));
  const evidence: Evidence[] = hit.locations.slice(0, MAX_EVIDENCE).map((l) => ({
    id: stableId('evidence', rule.id, hit.key, l.file, l.line, l.column),
    type: 'code',
    source: `rule:${rule.id}`,
    description: `${l.file}:${l.line}`,
    data: { file: l.file, line: l.line, column: l.column, ...(l.endLine ? { end_line: l.endLine } : {}) },
    entity_ids: [stableId('file', l.file)],
    collected_at: collectedAt,
    confidence,
  }));
  return {
    id: stableId('finding', rule.id, hit.key),
    analyzer_id: analyzerId,
    title: rule.title,
    description: `${hit.message}\n\nWhy it matters: ${rule.rationale}`,
    severity: hit.severity ?? rule.severity,
    category: rule.category,
    evidence,
    locations: hit.locations.map((l) => ({
      file: l.file,
      start_line: l.line,
      start_column: l.column,
      ...(l.endLine ? { end_line: l.endLine } : {}),
    })),
    suggested_fix: rule.fix,
    confidence,
    tags: [rule.id, analyzerId, rule.category],
    metadata: {
      rule_id: rule.id,
      rule_key: hit.key,
      occurrences: hit.locations.length,
      problems: hit.problems ?? hit.locations.length,
      confidence_basis: rule.basis,
      effort: rule.effort,
      ...(rule.quantifiableWith ? { quantifiable_with: rule.quantifiableWith } : {}),
      ...(hit.data ? { data: hit.data } : {}),
    },
    created_at: collectedAt,
  };
}

/**
 * An analyzer that evaluates a set of rules over the project's facts.
 * It requires `ctx.facts`; without facts it fails loudly instead of
 * returning an empty (and misleading) result.
 */
export class RuleAnalyzer implements Analyzer {
  readonly version = '2.0.0';
  readonly categories: OpportunityCategory[];

  constructor(
    readonly id: string,
    readonly name: string,
    readonly description: string,
    readonly rules: Rule[],
  ) {
    this.categories = [...new Set(rules.map((r) => r.category))];
  }

  async initialize(_ctx: AnalysisContext): Promise<void> {}

  async analyze(ctx: AnalysisContext): Promise<Finding[]> {
    if (!ctx.facts) {
      throw new Error(`${this.id} analyzer requires extracted project facts (run the @recurrsive/engine pipeline first)`);
    }
    const index = new FactIndex(ctx.facts);
    const at = nowISO();
    const findings: Finding[] = [];
    const custom = ctx.config.custom ?? {};
    const disabled = new Set((custom['disabledRules'] as string[] | undefined) ?? []);
    const feedback = (custom['ruleFeedback'] as Record<string, RuleFeedback> | undefined) ?? {};
    for (const rule of this.rules) {
      if (disabled.has(rule.id)) continue;
      const fb = feedback[rule.id];
      for (const hit of rule.check(ctx.facts, index)) {
        if (hit.locations.length === 0) continue;
        const calibrated: RuleHit = fb ? { ...hit, confidence: calibratedPrecision(hit.confidence ?? rule.precision, fb) } : hit;
        const f = hitToFinding(this.id, rule, calibrated, at);
        if (fb) {
          f.metadata = {
            ...f.metadata,
            confidence_basis: `${rule.basis}; calibrated with this project's decisions (${fb.confirmed} confirmed, ${fb.falsePositive} false positive)`,
          };
        }
        findings.push(f);
        ctx.emit(f);
      }
    }
    return findings;
  }

  async finalize(_ctx: AnalysisContext): Promise<Finding[]> {
    return [];
  }
}
