import { EngineSession } from './types';
import { PRIORITY_WEIGHTS, CognitiveLoadLevel } from './constants';

/**
 * Gets the numeric priority weight of a session with a default fallback to Medium (50).
 */
export function getPriorityWeight(session: EngineSession): number {
  if (session.priorityWeight !== undefined && session.priorityWeight !== null) {
    return session.priorityWeight;
  }
  // Backward compatibility: If older session has priority defined (1 to 3), map it.
  if (session.priority !== undefined && session.priority !== null) {
    if (session.priority === 1) return PRIORITY_WEIGHTS.HIGHEST; // 100
    if (session.priority === 2) return PRIORITY_WEIGHTS.MEDIUM;  // 50
    if (session.priority === 3) return PRIORITY_WEIGHTS.LOW;     // 25
  }
  return PRIORITY_WEIGHTS.MEDIUM; // Default fallback: 50
}

/**
 * Gets the cognitive load level of a session with a default fallback to Medium.
 */
export function getCognitiveLoad(session: EngineSession): CognitiveLoadLevel {
  return session.cognitiveLoad ?? 'medium';
}

/**
 * Computes a deterministic quality score for a specific ordering of sessions.
 * Higher scores represent better arrangements.
 */
export function scoreArrangement(sessions: EngineSession[]): number {
  let score = 0;
  const N = sessions.length;

  // 1. Strict Priority Constraint: Penalize if a lower-priority session comes before a higher-priority one.
  // This ensures Priority always wins over cognitive balancing.
  for (let i = 0; i < N; i++) {
    const wI = getPriorityWeight(sessions[i]);
    for (let j = i + 1; j < N; j++) {
      const wJ = getPriorityWeight(sessions[j]);
      if (wI < wJ) {
        score -= (wJ - wI) * 1000; // Heavy penalty for out-of-priority-order
      }
    }
  }

  // 2. Cognitive Load Model: Penalize consecutive Heavy sessions.
  // Provide minor positive rewards for healthy cool downs (Heavy -> Light/Medium).
  for (let i = 0; i < N - 1; i++) {
    const loadI = getCognitiveLoad(sessions[i]);
    const loadJ = getCognitiveLoad(sessions[i + 1]);

    if (loadI === 'heavy' && loadJ === 'heavy') {
      score -= 300; // Penalty for scheduling consecutive heavy sessions
    } else if (loadI === 'heavy' && loadJ === 'light') {
      score += 50;  // Bonus for optimal transition Heavy -> Light
    } else if (loadI === 'heavy' && loadJ === 'medium') {
      score += 20;  // Moderate bonus for Heavy -> Medium
    }
  }

  // 3. Chronological Order Tie-breaker:
  // If scores are equal, we prefer maintaining the original relative index order to respect user preferences.
  for (let i = 0; i < N; i++) {
    // Add a tiny fractional bonus for preserving original chronological order
    score += (N - i) * 0.01;
  }

  return score;
}

/**
 * Returns all permutations of an array. Safe for N <= 8.
 */
function getPermutations<T>(arr: T[]): T[][] {
  const result: T[][] = [];

  function permute(temp: T[], remaining: T[]) {
    if (remaining.length === 0) {
      result.push(temp);
      return;
    }
    for (let i = 0; i < remaining.length; i++) {
      permute([...temp, remaining[i]], [...remaining.slice(0, i), ...remaining.slice(i + 1)]);
    }
  }

  permute([], arr);
  return result;
}

/**
 * Optimizes the sequence of a day's study sessions based on priority weight and cognitive load.
 * Fallback to original ordering if no better option exists.
 */
export function optimizeSessionOrder(sessions: EngineSession[]): EngineSession[] {
  if (sessions.length <= 1) {
    return sessions;
  }

  // Limit full permutation search to small arrays (N <= 8) to keep complexity near O(n log n) or O(1) in practice.
  // For larger sets, we use a greedy heuristic slot-filler.
  if (sessions.length <= 8) {
    const permutations = getPermutations(sessions);
    let bestScore = -Infinity;
    let bestPermutation = sessions;

    for (const perm of permutations) {
      const score = scoreArrangement(perm);
      if (score > bestScore) {
        bestScore = score;
        bestPermutation = perm;
      }
    }

    return bestPermutation;
  } else {
    // Greedy heuristic: Group by priority weight descending.
    // Within each priority group, try to alternate heavy with light/medium.
    const priorityGroups: { [key: number]: EngineSession[] } = {};
    for (const s of sessions) {
      const w = getPriorityWeight(s);
      if (!priorityGroups[w]) {
        priorityGroups[w] = [];
      }
      priorityGroups[w].push(s);
    }

    const sortedWeights = Object.keys(priorityGroups)
      .map(Number)
      .sort((a, b) => b - a); // Descending weight

    const result: EngineSession[] = [];

    for (const w of sortedWeights) {
      const group = priorityGroups[w];
      // Sort group into heavy and non-heavy to facilitate alternating
      const heavies = group.filter(s => getCognitiveLoad(s) === 'heavy');
      const nonHeavies = group.filter(s => getCognitiveLoad(s) !== 'heavy');

      const interleaved: EngineSession[] = [];
      let hIdx = 0, nhIdx = 0;

      while (hIdx < heavies.length || nhIdx < nonHeavies.length) {
        if (hIdx < heavies.length) {
          interleaved.push(heavies[hIdx++]);
        }
        if (nhIdx < nonHeavies.length) {
          interleaved.push(nonHeavies[nhIdx++]);
        }
      }

      result.push(...interleaved);
    }

    return result;
  }
}
