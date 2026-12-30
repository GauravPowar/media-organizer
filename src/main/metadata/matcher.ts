import type { MetadataCandidate } from '../../shared/types';
import type { ParsedMediaFilename } from './filenameParser';

export interface MatchEvaluationResult {
  decision: 'matched' | 'ambiguous' | 'unmatched';
  selected: MetadataCandidate | null;
  scoredCandidates: MetadataCandidate[];
  reason: string | null;
}

export function normalizeTitleForMatch(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(norm: string): string[] {
  return norm.split(' ').filter((t) => t.length > 0);
}

function bigrams(str: string): string[] {
  const s = str.replace(/\s+/g, ' ');
  if (s.length < 2) return [s];
  const out: string[] = [];
  for (let i = 0; i < s.length - 1; i++) {
    out.push(s.slice(i, i + 2));
  }
  return out;
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const aBigrams = bigrams(a);
  const bBigrams = bigrams(b);
  const counts = new Map<string, number>();
  for (const bg of aBigrams) {
    counts.set(bg, (counts.get(bg) ?? 0) + 1);
  }
  let matches = 0;
  for (const bg of bBigrams) {
    const count = counts.get(bg) ?? 0;
    if (count > 0) {
      matches++;
      counts.set(bg, count - 1);
    }
  }
  return (2 * matches) / (aBigrams.length + bBigrams.length);
}

function tokenJaccard(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let intersect = 0;
  for (const t of setA) {
    if (setB.has(t)) intersect++;
  }
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersect / union;
}

function computeSingleTitleSimilarity(queryNorm: string, targetNorm: string): number {
  if (!queryNorm || !targetNorm) return 0;
  if (queryNorm === targetNorm) return 1.0;

  const compactA = queryNorm.replace(/\s+/g, '');
  const compactB = targetNorm.replace(/\s+/g, '');
  if (compactA === compactB) return 0.96;

  const jaccard = tokenJaccard(tokenize(queryNorm), tokenize(targetNorm));
  const dice = diceSimilarity(queryNorm, targetNorm);

  let prefixBonus = 0;
  if (targetNorm.startsWith(queryNorm + ' ') || queryNorm.startsWith(targetNorm + ' ')) {
    const ratio = Math.min(queryNorm.length, targetNorm.length) / Math.max(queryNorm.length, targetNorm.length);
    prefixBonus = 0.08 * ratio;
  }

  // Word-boundary concatenated token prefix match (e.g. "ReZero" vs "Re ZERO Starting Life...")
  const targetTokens = tokenize(targetNorm);
  if (compactA.length >= 4 && targetTokens.length > 1) {
    let acc = '';
    for (let i = 0; i < targetTokens.length - 1; i++) {
      acc += targetTokens[i];
      if (acc === compactA) {
        return 0.9;
      }
      if (acc.length > compactA.length) break;
    }
  }

  return Math.min(0.95, jaccard * 0.52 + dice * 0.44 + prefixBonus);
}

export function scoreMetadataCandidate(
  parsed: ParsedMediaFilename,
  candidate: MetadataCandidate,
  alternateQueryTitles: string[] = []
): number {
  const queryNorms = [parsed.parsedTitle, ...alternateQueryTitles]
    .map(normalizeTitleForMatch)
    .filter((s, idx, arr) => s.length > 0 && arr.indexOf(s) === idx);
  const candidateTitles = [candidate.title, ...candidate.alternativeTitles];

  let bestTitleSim = 0;
  for (const queryNorm of queryNorms) {
    for (const title of candidateTitles) {
      const candNorm = normalizeTitleForMatch(title);
      const sim = computeSingleTitleSimilarity(queryNorm, candNorm);
      if (sim > bestTitleSim) {
        bestTitleSim = sim;
      }
    }
  }

  // Strongly penalize poor title matches regardless of year/type
  if (bestTitleSim < 0.35) {
    return Number(Math.max(0, bestTitleSim * 0.5).toFixed(3));
  }

  let score = bestTitleSim * 0.78;

  // Type alignment
  if (parsed.detectedType === candidate.mediaType) {
    score += 0.08;
  } else if (
    (parsed.detectedType === 'anime' && candidate.mediaType === 'tv') ||
    (parsed.detectedType === 'tv' && candidate.mediaType === 'anime')
  ) {
    score += 0.01;
  } else {
    score -= 0.24;
  }

  // Year alignment
  if (parsed.year !== null && candidate.releaseYear !== null) {
    const diff = Math.abs(parsed.year - candidate.releaseYear);
    if (diff === 0) {
      score += 0.14;
    } else if (diff === 1) {
      score += 0.07;
    } else if (diff === 2) {
      score -= 0.08;
    } else {
      score -= 0.26;
    }
  } else if (parsed.year === null) {
    // Without a release year, give small exact-title bonus so unique series auto-match cleanly
    // while multiple identically-named titles tie close to each other and trigger ambiguous review.
    score += bestTitleSim >= 0.96 ? 0.06 : 0;
  }

  // Slight tie-breaker for well-known rated entries (never enough to override year/title gaps)
  if (candidate.rating !== null && candidate.rating > 0) {
    score += Math.min(0.02, candidate.rating * 0.002);
  }

  return Number(Math.max(0, Math.min(1, score)).toFixed(3));
}

export const AUTO_MATCH_THRESHOLD = 0.85;
export const AMBIGUOUS_MIN_THRESHOLD = 0.45;
export const MIN_RUNNER_UP_MARGIN = 0.08;

export function evaluateMatchCandidates(
  parsed: ParsedMediaFilename,
  candidates: MetadataCandidate[],
  alternateQueryTitles: string[] = []
): MatchEvaluationResult {
  const deduped = new Map<string, MetadataCandidate>();
  for (const c of candidates) {
    const key = `${c.provider}:${c.mediaType}:${c.externalId}`;
    const confidence = scoreMetadataCandidate(parsed, c, alternateQueryTitles);
    const scored = { ...c, confidence };
    const existing = deduped.get(key);
    if (!existing || scored.confidence > existing.confidence) {
      deduped.set(key, scored);
    }
  }

  const scoredCandidates = [...deduped.values()]
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 8);

  if (scoredCandidates.length === 0) {
    return {
      decision: 'unmatched',
      selected: null,
      scoredCandidates: [],
      reason: `No matches found for "${parsed.parsedTitle}".`,
    };
  }

  const top = scoredCandidates[0];
  const second = scoredCandidates[1] ?? null;

  if (top.confidence >= AUTO_MATCH_THRESHOLD) {
    const margin = second ? top.confidence - second.confidence : 1;
    // Also detect exact/near-exact title collision when year is absent
    const queryNorm = normalizeTitleForMatch(parsed.parsedTitle);
    const topNorm = normalizeTitleForMatch(top.title);
    const secondNorm = second ? normalizeTitleForMatch(second.title) : '';
    const sameTitleDifferentYear =
      second !== null &&
      parsed.year === null &&
      topNorm === queryNorm &&
      secondNorm === queryNorm &&
      top.releaseYear !== second.releaseYear;

    if (!sameTitleDifferentYear && margin >= MIN_RUNNER_UP_MARGIN) {
      return {
        decision: 'matched',
        selected: top,
        scoredCandidates,
        reason: null,
      };
    }

    return {
      decision: 'ambiguous',
      selected: null,
      scoredCandidates,
      reason: sameTitleDifferentYear
        ? `Multiple ${parsed.detectedType} titles share "${top.title}" from different years (${top.releaseYear ?? '?'} vs ${second?.releaseYear ?? '?'}).`
        : `Multiple close candidates matched "${parsed.parsedTitle}". Please choose the right match.`,
    };
  }

  if (top.confidence >= AMBIGUOUS_MIN_THRESHOLD) {
    return {
      decision: 'ambiguous',
      selected: null,
      scoredCandidates,
      reason: `Best match confidence (${Math.round(top.confidence * 100)}%) is below auto-accept threshold.`,
    };
  }

  return {
    decision: 'unmatched',
    selected: null,
    scoredCandidates,
    reason: `No high-confidence match found for "${parsed.parsedTitle}".`,
  };
}
