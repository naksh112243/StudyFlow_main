import { ScheduleItem, isFreeTimeBlock, normalizeToTimelineBlock, assertExhaustive } from './types';

export class TimelineAnalyzer {
  /**
   * Analyzes the timeline for efficiency, fragmentation, tiny gaps, and repeated short sessions.
   * Returns a score between 0 and 100 (where 100 is perfectly efficient) and total penalty.
   */
  static analyzeTimeline(items: ScheduleItem[]): {
    score: number;
    timelinePenalty: number;
    explanations: string[];
  } {
    let timelinePenalty = 0;
    const explanations: string[] = [];

    let consecutiveShortSessions = 0;
    let totalStudyMinutes = 0;
    let totalIdleMinutes = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (isFreeTimeBlock(item)) {
        totalIdleMinutes += item.durationMinutes;
        if (item.durationMinutes < 15) {
          timelinePenalty += 20;
          explanations.push(`[Timeline] Penalty: Tiny free-time gap of ${item.durationMinutes} mins is too short to be useful.`);
        }
        consecutiveShortSessions = 0;
        continue;
      }

      const block = normalizeToTimelineBlock(item);

      switch (block.type) {
        case 'study':
        case 'exam':
          totalStudyMinutes += block.durationMinutes;
          if (block.durationMinutes < 30) {
            consecutiveShortSessions++;
            if (consecutiveShortSessions >= 2) {
              timelinePenalty += 15;
              explanations.push(`[Timeline] Penalty: Consecutive short study sessions detected, causing fragmentation.`);
            }
          } else {
            consecutiveShortSessions = 0;
          }
          break;

        case 'break':
        case 'fixed':
        case 'meeting':
        case 'travel':
        case 'custom':
          consecutiveShortSessions = 0;
          break;

        default:
          assertExhaustive(block);
      }
    }

    // Unnecessary idle periods: if idle time exceeds study time by a large margin
    if (totalIdleMinutes > totalStudyMinutes && totalStudyMinutes > 0) {
      const ratio = totalIdleMinutes / totalStudyMinutes;
      if (ratio > 1.5) {
        const excessPenalty = Math.min(50, (ratio - 1.5) * 20);
        timelinePenalty += excessPenalty;
        explanations.push(`[Timeline] Penalty: High ratio of idle time to study time (${ratio.toFixed(2)}x) reduces timeline efficiency.`);
      }
    }

    const score = Math.max(0, 100 - timelinePenalty);

    return {
      score,
      timelinePenalty,
      explanations,
    };
  }
}
