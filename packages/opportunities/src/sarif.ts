/**
 * SARIF 2.1.0 export (the single implementation used by every surface).
 *
 * - one reporting descriptor per Recurrsive rule (stable `ruleId`),
 * - one result per location, with 1-based regions,
 * - artifact URIs relative to `%SRCROOT%`, percent-encoded per RFC 3986,
 * - `security-severity` for security results (GitHub code scanning),
 * - confidence, effort and impact quantification status as properties.
 *
 * Validated against the official OASIS schema in the test suite.
 */

import type { Opportunity, Severity, SourceLocation } from '@recurrsive/core';
import { VERSION, appendAll } from '@recurrsive/core';

type SarifLevel = 'error' | 'warning' | 'note' | 'none';

interface SarifRegion {
  startLine: number;
  startColumn?: number;
  endLine?: number;
}

interface SarifLocation {
  physicalLocation: {
    artifactLocation: { uri: string; uriBaseId: '%SRCROOT%' };
    region?: SarifRegion;
  };
}

interface SarifRule {
  id: string;
  name: string;
  shortDescription: { text: string };
  fullDescription: { text: string };
  help: { text: string; markdown: string };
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
  properties: Record<string, unknown>;
}

export interface SarifLog {
  $schema: string;
  version: '2.1.0';
  runs: Array<{
    tool: { driver: { name: string; version: string; semanticVersion: string; informationUri: string; rules: SarifRule[] } };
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

/** A rule's description, from the first opportunity of it: its title without the count, its fix and why. */
function sarifRule(o: Opportunity, id: string): SarifRule {
  const title = o.title.replace(/\s*\(\d+( in \d+ files)?\)$/, '');
  const security = o.category === 'security';
  return {
    id,
    name: id.replace(/[^A-Za-z0-9]+(.)/g, (_m, c: string) => c.toUpperCase()),
    shortDescription: { text: title },
    fullDescription: { text: o.expected_impact.summary || title },
    help: { text: o.recommendation, markdown: `**Fix:** ${o.recommendation}\n\n**Why:** ${o.expected_impact.summary}` },
    defaultConfiguration: { level: LEVEL[o.severity] },
    properties: {
      tags: [...new Set([o.category, ...(security ? ['security'] : [])])],
      precision: o.confidence >= 0.85 ? 'high' : o.confidence >= 0.65 ? 'medium' : 'low',
      ...(security ? { 'security-severity': SECURITY_SEVERITY[o.severity] } : {}),
    },
  };
}

/** One result per location of an opportunity; one without a location for a project-level opportunity. */
function sarifResults(o: Opportunity, id: string, index: number): SarifResult[] {
  const quant = o.expected_impact.quantification;
  const locations: Array<SourceLocation | undefined> = o.locations.length > 0 ? o.locations : [undefined];
  return locations.map((loc) => {
    const r = loc ? region(loc) : undefined;
    return {
      ruleId: id,
      ruleIndex: index,
      level: LEVEL[o.severity],
      message: { text: `${o.title}: ${o.recommendation}` },
      locations: loc ? [{ physicalLocation: { artifactLocation: { uri: toSarifUri(loc.file), uriBaseId: '%SRCROOT%' }, ...(r ? { region: r } : {}) } }] : [],
      partialFingerprints: { 'recurrsive/v1': `${id}:${loc?.file ?? ''}:${loc?.start_line ?? 0}` },
      properties: {
        opportunityId: o.id,
        confidence: o.confidence,
        effortHours: o.effort.estimated_hours,
        impact: quant?.status === 'quantified' ? `${quant.low}–${quant.high} ${quant.unit}` : 'not quantified',
        ...(o.category === 'security' ? { 'security-severity': SECURITY_SEVERITY[o.severity] } : {}),
      },
    };
  });
}

/** Opportunities that need no more work are not reported. */
const CLOSED_FOR_SARIF = new Set(['rejected', 'archived', 'validated']);

/** The open opportunities as a SARIF 2.1.0 log: one rule per Recurrsive rule, one result per location. */
export function exportToSarif(opportunities: readonly Opportunity[]): string {
  const rules: SarifRule[] = [];
  const ruleIndex = new Map<string, number>();
  const results: SarifResult[] = [];
  for (const o of opportunities) {
    if (CLOSED_FOR_SARIF.has(o.status)) continue;
    const id = ruleIdOf(o);
    if (!ruleIndex.has(id)) {
      ruleIndex.set(id, rules.length);
      rules.push(sarifRule(o, id));
    }
    appendAll(results, sarifResults(o, id, ruleIndex.get(id)!));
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
          informationUri: 'https://recurrsive.com',
          rules,
        },
      },
      originalUriBaseIds: { '%SRCROOT%': { description: { text: 'Root of the analyzed repository' } } },
      results,
    }],
  };
  return JSON.stringify(log, null, 2);
}
