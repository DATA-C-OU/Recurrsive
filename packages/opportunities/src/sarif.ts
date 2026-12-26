/**
 * SARIF 2.1.0 export (the single implementation used by every surface).
 *
 * - one reporting descriptor per Recurrsive rule (stable `ruleId`),
 * - one result per location, with 1-based regions and the code kept there,
 * - the repository and commit analyzed, when they are known,
 * - artifact URIs relative to `%SRCROOT%`, percent-encoded per RFC 3986,
 * - `security-severity` for security results (GitHub code scanning),
 * - each rule's help with an example of what it finds and what it advises, and
 *   the address of its page,
 * - confidence, effort and impact quantification status as properties.
 *
 * Validated against the official OASIS schema in the test suite.
 */

import type { CodeSource, KeptCode, Opportunity, RuleExample, Severity, SourceLocation } from '@recurrsive/core';
import { CHECK_YOURSELF, PRODUCT_SITE, VERSION, appendAll, codeAt, hostedRepository, rulePage } from '@recurrsive/core';

type SarifLevel = 'error' | 'warning' | 'note' | 'none';

interface SarifRegion {
  startLine: number;
  startColumn?: number;
  endLine?: number;
  snippet?: { text: string };
}

interface SarifLocation {
  physicalLocation: {
    artifactLocation: { uri: string; uriBaseId: '%SRCROOT%' };
    region?: SarifRegion;
    /** The lines around it, for a viewer without the file. */
    contextRegion?: SarifRegion;
  };
}

interface SarifRule {
  id: string;
  name: string;
  shortDescription: { text: string };
  fullDescription: { text: string };
  help: { text: string; markdown: string };
  helpUri?: string;
  defaultConfiguration: { level: SarifLevel };
  properties: Record<string, unknown>;
}

interface SarifResult {
  ruleId: string;
  ruleIndex: number;
  level: SarifLevel;
  message: { text: string };
  locations: SarifLocation[];
  partialFingerprints: Record<string, string>;
  /** How the place is reached, a step a location, ending at the place: a viewer walks it. */
  codeFlows?: Array<{ threadFlows: Array<{ locations: Array<{ location: SarifLocation & { message: { text: string } } }> }> }>;
  /** The place it is read beside, with what stands there. */
  relatedLocations?: Array<SarifLocation & { message: { text: string } }>;
  properties: Record<string, unknown>;
}

export interface SarifLog {
  $schema: string;
  version: '2.1.0';
  runs: Array<{
    tool: { driver: { name: string; version: string; semanticVersion: string; informationUri: string; rules: SarifRule[] } };
    /** The commit analyzed, when the project is a repository with an address. */
    versionControlProvenance?: Array<{ repositoryUri: string; revisionId?: string; branch?: string }>;
    originalUriBaseIds: Record<string, { description: { text: string } }>;
    results: SarifResult[];
  }>;
}

const LEVEL: Record<Severity, SarifLevel> = { critical: 'error', high: 'error', medium: 'warning', low: 'note', info: 'note' };
/** GitHub code scanning maps 9.0+ critical, 7.0–8.9 high, 4.0–6.9 medium, 0.1–3.9 low. */
const SECURITY_SEVERITY: Record<Severity, string> = { critical: '9.5', high: '8.0', medium: '5.5', low: '3.0', info: '1.0' };

/** Repository-relative path → RFC 3986 relative reference (each segment percent-encoded). */
export function toSarifUri(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function ruleIdOf(o: Opportunity): string {
  return o.tags?.[0] ?? `${o.category}.${o.type}`;
}

function region(loc: SourceLocation): SarifRegion | undefined {
  if (!loc.start_line || loc.start_line < 1) return undefined;
  const r: SarifRegion = { startLine: loc.start_line };
  if (loc.start_column && loc.start_column >= 1) r.startColumn = loc.start_column;
  if (loc.end_line && loc.end_line >= loc.start_line) r.endLine = loc.end_line;
  return r;
}

/** Where a result is: its file, its lines, and the code kept there when all of it was (a long construct's is cut, and a region says every line it has). */
function physicalLocation(loc: SourceLocation, code: KeptCode | null | undefined): SarifLocation['physicalLocation'] {
  const r = region(loc);
  const kept = codeAt(code, loc);
  const lines = kept && !kept.gap ? kept.lines : [];
  const text = (from: number, to: number): string => lines.filter((l) => l.n >= from && l.n <= to).map((l) => l.text).join('\n');
  const [first, last] = [lines[0]?.n, lines.at(-1)?.n];
  const shown = r && first !== undefined && last !== undefined && last >= (r.endLine ?? r.startLine);
  return {
    artifactLocation: { uri: toSarifUri(loc.file), uriBaseId: '%SRCROOT%' },
    ...(r ? { region: { ...r, ...(shown ? { snippet: { text: text(r.startLine, r.endLine ?? r.startLine) } } : {}) } } : {}),
    ...(shown ? { contextRegion: { startLine: first, endLine: last, snippet: { text: text(first, last) } } } : {}),
  };
}

/** An opportunity's title without the count of its places. */
const titleOf = (o: Opportunity): string => o.title.replace(/\s*\(\d+( in \d+ files)?\)$/, '');

/** An example as a viewer of Markdown draws it: a diff of each file, from what the rule finds to what it advises. */
const drawn = ({ files }: RuleExample): string =>
  `**In an example** (what it finds, and what it advises):\n\n${files.map(({ file, change }) => {
    const fence = '`'.repeat([...change.matchAll(/`{3,}/g)].reduce((most, [run]) => Math.max(most, run.length + 1), 3));
    return `\`${file}\`\n\n${fence}diff\n${change}\n${fence}`;
  }).join('\n\n')}`;

/** A rule's description, from the first opportunity of it: its title without the count, its fix, why, and an example. */
function sarifRule(o: Opportunity, id: string, example: RuleExample | null): SarifRule {
  const title = titleOf(o);
  const security = o.category === 'security';
  return {
    id,
    name: id.replace(/[^A-Za-z0-9]+(.)/g, (_m, c: string) => c.toUpperCase()),
    shortDescription: { text: title },
    fullDescription: { text: o.expected_impact.summary || title },
    help: { text: o.recommendation, markdown: `**Fix:** ${o.recommendation}${o.validation.check_yourself ? `\n\n**${CHECK_YOURSELF}:** ${o.validation.check_yourself}` : ''}\n\n**Why:** ${o.expected_impact.summary}${o.known_as ? `\n\n**Also called:** ${o.known_as.map((k) => (k.address ? `[${k.name}](${k.address})` : k.name)).join(', ')}` : ''}${example ? `\n\n${drawn(example)}` : ''}` },
    ...(example ? { helpUri: rulePage(id) } : {}),
    defaultConfiguration: { level: LEVEL[o.severity] },
    properties: {
      tags: [...new Set([o.category, ...(security ? ['security'] : []), ...(o.known_as ?? []).flatMap((k) => k.tag ?? [])])],
      precision: o.confidence >= 0.85 ? 'high' : o.confidence >= 0.65 ? 'medium' : 'low',
      ...(security ? { 'security-severity': SECURITY_SEVERITY[o.severity] } : {}),
    },
  };
}

/** One result per location of an opportunity; one without a location for a project-level opportunity. */
function sarifResults(o: Opportunity, id: string, index: number, code: KeptCode | null | undefined): SarifResult[] {
  const quant = o.expected_impact.quantification;
  const locations: Array<SourceLocation | undefined> = o.locations.length > 0 ? o.locations : [undefined];
  const title = titleOf(o);
  return locations.map((loc) => {
    return {
      ruleId: id,
      ruleIndex: index,
      // A place that says how severe it is has its own level
      level: LEVEL[loc?.severity ?? o.severity],
      message: { text: `${o.title}: ${o.recommendation}` },
      locations: loc ? [{ physicalLocation: physicalLocation(loc, code) }] : [],
      ...(loc?.way ? { codeFlows: [{ threadFlows: [{ locations: [...loc.way.map((step) => ({ at: step, says: step.says })), { at: loc, says: title }].map(({ at, says }) => ({ location: { physicalLocation: physicalLocation(at, code), message: { text: says } } })) }] }] } : {}),
      ...(loc?.beside ? { relatedLocations: [{ physicalLocation: physicalLocation(loc.beside, code), message: { text: loc.beside.says } }] } : {}),
      partialFingerprints: { 'recurrsive/v1': `${id}:${loc?.file ?? ''}:${loc?.start_line ?? 0}` },
      properties: {
        opportunityId: o.id,
        confidence: o.confidence,
        effortHours: o.effort.estimated_hours,
        impact: quant?.status === 'quantified' ? `${quant.low}–${quant.high} ${quant.unit}` : 'not quantified',
        ...(o.category === 'security' ? { 'security-severity': SECURITY_SEVERITY[loc?.severity ?? o.severity] } : {}),
      },
    };
  });
}

/** Opportunities that need no more work are not reported. */
const CLOSED_FOR_SARIF = new Set(['rejected', 'archived', 'validated']);

/** Where the opportunities are from, and what shows their rules. */
interface SarifFrom extends Partial<CodeSource> {
  branch?: string | null | undefined;
  /** What a rule finds and advises, in the language of a file; null for a rule the product no longer has. */
  exampleFor?: (ruleId: string, file?: string) => RuleExample | null;
}

/** The open opportunities as a SARIF 2.1.0 log: one rule per Recurrsive rule, one result per location. */
export function exportToSarif(opportunities: readonly Opportunity[], from: SarifFrom = {}): string {
  const host = from.repository ? hostedRepository(from.repository) : null;
  const rules: SarifRule[] = [];
  const ruleIndex = new Map<string, number>();
  const results: SarifResult[] = [];
  for (const o of opportunities) {
    if (CLOSED_FOR_SARIF.has(o.status)) continue;
    const id = ruleIdOf(o);
    if (!ruleIndex.has(id)) {
      ruleIndex.set(id, rules.length);
      rules.push(sarifRule(o, id, from.exampleFor?.(id, o.locations[0]?.file) ?? null));
    }
    appendAll(results, sarifResults(o, id, ruleIndex.get(id)!, from.kept));
  }

  const log: SarifLog = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'Recurrsive',
          version: VERSION,
          semanticVersion: VERSION,
          // the product's own address: it does not move when the repository does
          informationUri: PRODUCT_SITE,
          rules,
        },
      },
      ...(host ? { versionControlProvenance: [{ repositoryUri: host.web, ...(from.commit ? { revisionId: from.commit } : {}), ...(from.branch ? { branch: from.branch } : {}) }] } : {}),
      originalUriBaseIds: { '%SRCROOT%': { description: { text: 'Root of the analyzed repository' } } },
      results,
    }],
  };
  return JSON.stringify(log, null, 2);
}
