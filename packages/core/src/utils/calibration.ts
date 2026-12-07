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
