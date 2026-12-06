export type MatchLevel = "high" | "possible" | "low";

/**
 * Score thresholds depend on the vector space: raw Gemini cosine scores sit
 * high for everything (unrelated photos ~0.70), projected scores spread out
 * (unrelated photos <0.40). These are uncalibrated buckets, NOT probabilities.
 */
export type ScoreProfile = {
  name: "raw" | "projected";
  high: number;
  possible: number;
  /** Below this top score, results are hidden regardless of margin. */
  hardRejectBelow: number;
  /** Top score that always shows results (also the per-row floor). */
  minScore: number;
  /** A weaker top score still passes when it clearly beats the runner-up. */
  weakMinTop: number;
  weakMinMargin: number;
};

export const RAW_SCORE_PROFILE: ScoreProfile = {
  name: "raw",
  high: 0.75,
  possible: 0.6,
  hardRejectBelow: 0.48,
  minScore: 0.6,
  weakMinTop: 0.52,
  weakMinMargin: 0.035,
};

/**
 * Measured on the WCCN-PCA space (2026-12-06): unrelated photos topped out at
 * 0.39; recolored / phone-style catalog photos scored 0.51–0.90; correct
 * lifestyle→studio matches had a 5th percentile of 0.79.
 */
export const PROJECTED_SCORE_PROFILE: ScoreProfile = {
  name: "projected",
  high: 0.8,
  possible: 0.62,
  hardRejectBelow: 0.42,
  minScore: 0.5,
  weakMinTop: 0.45,
  weakMinMargin: 0.05,
};

/** @deprecated use RAW_SCORE_PROFILE */
export const POC_MATCH_LEVEL_THRESHOLDS = {
  high: RAW_SCORE_PROFILE.high,
  possible: RAW_SCORE_PROFILE.possible,
} as const;

export function matchLevelFromScore(
  similarityScore: number,
  profile: ScoreProfile = RAW_SCORE_PROFILE,
): MatchLevel {
  if (similarityScore >= profile.high) return "high";
  if (similarityScore >= profile.possible) return "possible";
  return "low";
}
