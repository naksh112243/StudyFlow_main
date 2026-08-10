import { ScheduleItem, isFreeTimeBlock, normalizeToTimelineBlock, assertExhaustive } from './types';

export class DistributionAnalyzer {
  /**
   * Analyzes how study subjects are distributed.
   * - One subject dominating the day (>70% of total study time)
   * - Under-represented or left-out subjects (starvation)
   * Returns a score between 0 and 100, and a distribution penalty.
   */
  static analyzeDistribution(items: ScheduleItem[]): {
    score: number;
    distributionPenalty: number;
    explanations: string[];
  } {
    let distributionPenalty = 0;
    const explanations: string[] = [];

    const subjectDurations: { [subjectId: string]: number } = {};
    let totalStudyTime = 0;

    for (const item of items) {
      if (isFreeTimeBlock(item)) continue;
      const block = normalizeToTimelineBlock(item);

      switch (block.type) {
        case 'study':
        case 'exam': {
          const subId = ('subjectId' in block && block.subjectId) || block.title || 'Study';
          subjectDurations[subId] = (subjectDurations[subId] || 0) + block.durationMinutes;
          totalStudyTime += block.durationMinutes;
          break;
        }

        case 'fixed':
        case 'break':
        case 'meeting':
        case 'travel':
        case 'custom':
          break;

        default:
          assertExhaustive(block);
      }
    }

    const uniqueSubjectsCount = Object.keys(subjectDurations).length;

    if (totalStudyTime > 0 && uniqueSubjectsCount > 1) {
      for (const [subId, duration] of Object.entries(subjectDurations)) {
        const percentage = (duration / totalStudyTime) * 100;
        
        // Single subject dominating penalty (> 70%)
        if (percentage > 70) {
          const excess = percentage - 70;
          const penalty = Math.min(40, excess * 1.5);
          distributionPenalty += penalty;
          explanations.push(`[Distribution] Penalty: "${subId}" dominates the day with ${percentage.toFixed(1)}% of total study time.`);
        }

        // Long starvation penalty (very low representation compared to average)
        const expectedAverage = 100 / uniqueSubjectsCount;
        if (percentage < expectedAverage * 0.2) {
          distributionPenalty += 15;
          explanations.push(`[Distribution] Penalty: Subject "${subId}" is under-represented (${percentage.toFixed(1)}% vs expected average of ${expectedAverage.toFixed(1)}%).`);
        }
      }
    }

    // Reward high-variety days if subjects are balanced
    if (uniqueSubjectsCount >= 3 && distributionPenalty === 0) {
      explanations.push(`[Distribution] Bonus: Excellent, healthy variety and balanced subject distribution across ${uniqueSubjectsCount} subjects.`);
    }

    const score = Math.max(0, 100 - distributionPenalty);

    return {
      score,
      distributionPenalty,
      explanations,
    };
  }
}
