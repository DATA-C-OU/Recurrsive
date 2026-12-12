/**
 * Confidence calibration from a project's own decisions.
 */

/** Per-rule decisions: confirmed (accepted/worked on/validated) vs. rejected as a false positive. */
export interface RuleFeedback {
  confirmed: number;
  falsePositive: number;
}

/**
 * Posterior precision: the rule's stated precision is a prior worth
 * `priorWeight` decisions, updated with this project's confirmations and
 * false-positive rejections (Beta-binomial posterior mean).
 */
export function calibratedPrecision(prior: number, feedback: RuleFeedback | undefined, priorWeight = 10): number {
  if (!feedback || feedback.confirmed + feedback.falsePositive === 0) return prior;
  const alpha = prior * priorWeight + feedback.confirmed;
  const beta = (1 - prior) * priorWeight + feedback.falsePositive;
  return Math.round((alpha / (alpha + beta)) * 1000) / 1000;
}

/** What reviewers judged of a rule's findings, read against the code: true, false, or true as written and arguable as a problem. */
export interface Judged {
  true_positive: number;
  false_positive: number;
  debatable: number;
}

/**
 * A rule's precision as judged: its author's estimate is a prior worth
 * `priorWeight` findings, updated with what reviewers judged of the findings
 * it reports (the same posterior a project's own decisions move). A debatable
 * finding is neither confirmed nor refuted, and counts half as each: a rule
 * whose findings reviewers mostly call arguable does not keep an estimate of
 * near certainty.
 */
export function judgedPrecision(prior: number, judged: Judged | undefined, priorWeight = 10): number {
  if (!judged) return prior;
  return calibratedPrecision(prior, { confirmed: judged.true_positive + judged.debatable / 2, falsePositive: judged.false_positive + judged.debatable / 2 }, priorWeight);
}
