/**
 * What reviewers judged of the findings each rule still reports, on the
 * audited repositories (evaluation/precision/labels.json). Written by
 * scripts/precision.mjs with its results; a test holds it to them. Each
 * rule's stated precision is brought to these counts (rules/index.ts).
 */

import type { Judged } from '#core';

export const JUDGED: Readonly<Record<string, Judged>> = {
  'ai.llm-call-unhandled': { true_positive: 0, false_positive: 2, debatable: 1 },
  'ai.llm-call-without-output-cap': { true_positive: 0, false_positive: 0, debatable: 9 },
  'ai.llm-call-without-timeout': { true_positive: 2, false_positive: 0, debatable: 3 },
  'ai.no-llm-observability': { true_positive: 0, false_positive: 0, debatable: 1 },
  'api.mutating-endpoint-without-validation': { true_positive: 3, false_positive: 2, debatable: 4 },
  'architecture.change-coupling': { true_positive: 5, false_positive: 0, debatable: 7 },
  'architecture.complex-function': { true_positive: 13, false_positive: 1, debatable: 8 },
  'architecture.copied-function': { true_positive: 7, false_positive: 0, debatable: 2 },
  'architecture.hotspot': { true_positive: 11, false_positive: 2, debatable: 2 },
  'architecture.import-cycle': { true_positive: 20, false_positive: 0, debatable: 8 },
  'architecture.knowledge-concentration': { true_positive: 0, false_positive: 2, debatable: 4 },
  'architecture.oversized-module': { true_positive: 3, false_positive: 0, debatable: 1 },
  'architecture.unused-export': { true_positive: 8, false_positive: 0, debatable: 0 },
  'data.destructive-migration': { true_positive: 0, false_positive: 1, debatable: 0 },
  'dependency.undeclared-import': { true_positive: 3, false_positive: 0, debatable: 0 },
  'dependency.unused-runtime-dependency': { true_positive: 10, false_positive: 3, debatable: 0 },
  'dependency.version-drift': { true_positive: 3, false_positive: 0, debatable: 0 },
  'devex.no-ci': { true_positive: 1, false_positive: 0, debatable: 0 },
  'docs.missing-security-policy': { true_positive: 3, false_positive: 0, debatable: 1 },
  'docs.undocumented-env-vars': { true_positive: 8, false_positive: 0, debatable: 1 },
  'performance.blocking-work': { true_positive: 1, false_positive: 5, debatable: 2 },
  'performance.sequential-await-in-loop': { true_positive: 7, false_positive: 7, debatable: 4 },
  'reliability.defect-prone-file': { true_positive: 5, false_positive: 1, debatable: 8 },
  'reliability.fix-missed-copy': { true_positive: 0, false_positive: 1, debatable: 0 },
  'reliability.http-call-without-timeout': { true_positive: 5, false_positive: 3, debatable: 10 },
  'reliability.swallowed-error': { true_positive: 1, false_positive: 2, debatable: 2 },
  'security.container-runs-as-root': { true_positive: 1, false_positive: 0, debatable: 0 },
  'security.html-injection': { true_positive: 0, false_positive: 4, debatable: 3 },
  'security.insecure-random-token': { true_positive: 0, false_positive: 1, debatable: 0 },
  'security.unpinned-ci-actions': { true_positive: 9, false_positive: 0, debatable: 7 },
  'ux.click-handler-not-keyboard-accessible': { true_positive: 11, false_positive: 1, debatable: 0 },
};
