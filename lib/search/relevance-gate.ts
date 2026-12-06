import { RAW_SCORE_PROFILE, type ScoreProfile } from "@/lib/search/match-level";

export type RelevanceGateResult<T extends { similarityScore: number }> = {
  results: T[];
  rejected: boolean;
  topSimilarityScore: number;
};

/** Raw-space defaults, kept for existing callers. */
export const HARD_REJECT_BELOW = RAW_SCORE_PROFILE.hardRejectBelow;
export const WEAK_MATCH_MIN_TOP = RAW_SCORE_PROFILE.weakMinTop;
export const WEAK_MATCH_MIN_MARGIN = RAW_SCORE_PROFILE.weakMinMargin;

/**
 * Drop results when the query is off-topic. Uses a minimum score plus a margin
 * check so phone/camera photos can pass when one product clearly wins, while
 * random photos with flat scores stay rejected.
 */
export function applyRelevanceGate<T extends { similarityScore: number }>(
  results: T[],
  minScore: number,
  profile: ScoreProfile = RAW_SCORE_PROFILE,
): RelevanceGateResult<T> {
  if (results.length === 0) {
    return { results: [], rejected: false, topSimilarityScore: 0 };
  }
  const topSimilarityScore = results[0].similarityScore;
  const secondScore = results[1]?.similarityScore ?? 0;
  const margin = topSimilarityScore - secondScore;

  if (topSimilarityScore < profile.hardRejectBelow) {
    return { results: [], rejected: true, topSimilarityScore };
  }

  const passesStrict = topSimilarityScore >= minScore;
  const passesConfidentWeak =
    topSimilarityScore >= profile.weakMinTop && margin >= profile.weakMinMargin;

  if (!passesStrict && !passesConfidentWeak) {
    return { results: [], rejected: true, topSimilarityScore };
  }

  const rowFloor = passesStrict ? minScore : profile.weakMinTop;
  return {
    results: results.filter((row) => row.similarityScore >= rowFloor),
    rejected: false,
    topSimilarityScore,
  };
}

export const DEFAULT_SEARCH_MIN_SIMILARITY = RAW_SCORE_PROFILE.possible;
