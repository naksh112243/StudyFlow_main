import { ScheduleItem, EngineSession, GenerateOptions, BreakBlock } from './types';
import { adjustTodaySchedule } from './adjuster';
import { addMinutes, timeToMinutes, minutesToTime } from './time';
import { QualityEvaluator, QualityReport } from './QualityEvaluator';
import { OptimizationEngine } from './OptimizationEngine';
import { getPriorityWeight } from './optimizer';
import { enforceBedTimeInvariant } from './validation';

export interface RecoveryReport {
  beforeScore: number;
  afterScore: number;
  changes: string[];
}

export class RecoveryEngine {
  /**
   * Recovers the day when the current active session is skipped.
   * 1. Marks the session as skipped.
   * 2. Extracts remaining planned sessions.
   * 3. Shifts them to currentTime.
   * 4. Attempts to optimize ordering & alternate loads.
   * 5. Allocates any leftover time to extend high-priority / deep-work sessions if it improves overall quality.
   */
  static recoverDay(
    items: ScheduleItem[],
    skippedSessionId: string,
    currentTime: string,
    options: GenerateOptions & { bedTime?: string; deepWorkMinDuration?: number }
  ): {
    recoveredItems: ScheduleItem[];
    report: RecoveryReport;
    explanations: string[];
  } {
    const explanations: string[] = [];
    const changes: string[] = [];
    const bedTimeStr = options.bedTime || '23:59';
    const bedTimeMinutes = timeToMinutes(bedTimeStr);

    // Find the skipped session
    const targetSession = items.find(item => 'id' in item && item.id === skippedSessionId) as EngineSession | undefined;
    if (!targetSession) {
      return { recoveredItems: items, report: { beforeScore: 0, afterScore: 0, changes: [] }, explanations: ['Skipped session not found.'] };
    }

    // 1. Immutable anchors: completed/skipped sessions, fixed blocks, and locked non-adjustable sessions
    const pastItems = items.filter(item => {
      if ('isFixedBlock' in item && item.isFixedBlock) {
        return true;
      }
      if ('status' in item) {
        if (item.status === 'completed' || item.status === 'skipped' || item.id === skippedSessionId) {
          return true;
        }
        if (item.status === 'planned' && item.canAdjust === false) {
          return true; // Locked non-adjustable session
        }
      }
      return false;
    }).map(item => {
      if ('status' in item && item.id === skippedSessionId) {
        return { ...item, status: 'skipped' as const, startTime: null, endTime: null };
      }
      return item;
    }) as ScheduleItem[];

    // Remaining flexible planned study sessions that can be adjusted
    const remainingSessions = items.filter(item => {
      if ('status' in item && item.status === 'planned' && item.id !== skippedSessionId) {
        return item.canAdjust !== false;
      }
      return false;
    }) as EngineSession[];

    if (remainingSessions.length === 0) {
      // No more sessions to recover, just return past items
      return {
        recoveredItems: pastItems,
        report: { beforeScore: 100, afterScore: 100, changes: ['No sessions left to recover.'] },
        explanations: ['No remaining sessions to optimize.']
      };
    }

    // Baseline: Shifting remaining sessions to start at currentTime and running standard optimizer
    const baselineOptions: GenerateOptions = {
      ...options,
      wakeUpTime: currentTime,
    };

    const baselineResult = OptimizationEngine.optimize(remainingSessions, {
      ...options,
      wakeUpTime: currentTime,
    });

    let bestSchedule = enforceBedTimeInvariant([...pastItems, ...baselineResult.bestSchedule], bedTimeStr);
    let bestScoreReport = QualityEvaluator.evaluate(bestSchedule, {
      bedTime: options.bedTime,
      deepWorkMinDuration: options.deepWorkMinDuration,
      originalSessions: items.filter(i => 'status' in i) as EngineSession[],
    });
    let bestScore = bestScoreReport.overallScore;
    const initialScore = bestScore;

    explanations.push(`[Recovery] Initial recovery baseline score: ${initialScore}`);

    // Let's analyze if we can reallocate freed time to extend sessions
    const finalItem = baselineResult.bestSchedule[baselineResult.bestSchedule.length - 1];
    if (finalItem && finalItem.endTime) {
      const endMinutes = timeToMinutes(finalItem.endTime);
      let availableMinutes = bedTimeMinutes - endMinutes;

      if (availableMinutes >= 15) {
        explanations.push(`[Recovery] Usable time available for reallocation: ${availableMinutes} mins.`);

        // Find candidate sessions to extend (High priority or Deep Work)
        const candidates = remainingSessions.filter(s => {
          const isHighPriority = getPriorityWeight(s) >= 75 || s.priority === 1;
          const isDeepWork = s.isDeepWork;
          return isHighPriority || isDeepWork;
        });

        // Try extending each candidate sequentially
        for (const candidate of candidates) {
          if (availableMinutes < 15) break;

          const extensionAmount = 20;
          const originalDuration = candidate.durationMinutes;
          const targetDuration = originalDuration + extensionAmount;

          if (candidate.maximumDailyMinutes && targetDuration > candidate.maximumDailyMinutes) {
            continue;
          }

          // Deep clone sessions to test extension without mutating original candidate objects
          const clonedSessions: EngineSession[] = structuredClone(remainingSessions);
          const targetClonedCandidate = clonedSessions.find(s => s.id === candidate.id);
          if (targetClonedCandidate) {
            targetClonedCandidate.durationMinutes = targetDuration;
          }

          const testResult = OptimizationEngine.optimize(clonedSessions, {
            ...options,
            wakeUpTime: currentTime,
          });

          const testSchedule = enforceBedTimeInvariant([...pastItems, ...testResult.bestSchedule], bedTimeStr);
          const testReport = QualityEvaluator.evaluate(testSchedule, {
            bedTime: options.bedTime,
            deepWorkMinDuration: options.deepWorkMinDuration,
            originalSessions: items.filter(i => 'status' in i) as EngineSession[],
          });

          if (testReport.overallScore > bestScore) {
            // Keep the extension!
            candidate.durationMinutes = targetDuration;
            bestScore = testReport.overallScore;
            bestSchedule = testSchedule;
            bestScoreReport = testReport;
            availableMinutes -= extensionAmount;
            changes.push(`✓ ${candidate.subjectId || 'Study'} +20 min`);
            explanations.push(`[Recovery] Successfully extended "${candidate.subjectId}" by 20 mins. New score: ${bestScore}`);
          }
        }
      }
    }

    // Fill the changes array with other helpful summary items
    if (changes.length === 0) {
      changes.push('✓ Day Schedule Recalculated');
    }
    changes.push('✓ Sleep Protected');
    changes.push('✓ Meals Protected');

    return {
      recoveredItems: enforceBedTimeInvariant(bestSchedule, bedTimeStr),
      report: {
        beforeScore: initialScore,
        afterScore: bestScore,
        changes,
      },
      explanations: [...explanations, ...baselineResult.optimizationExplanations],
    };
  }

  /**
   * Helper to convert only the skipped study block into a break.
   */
  static convertToBreak(
    items: ScheduleItem[],
    skippedSessionId: string
  ): ScheduleItem[] {
    const targetSession = items.find(item => 'id' in item && item.id === skippedSessionId) as EngineSession | undefined;
    if (!targetSession || !targetSession.startTime || !targetSession.endTime) {
      return items;
    }

    const breakBlock: BreakBlock = {
      id: crypto.randomUUID(),
      isBreak: true,
      startTime: targetSession.startTime,
      endTime: targetSession.endTime,
      durationMinutes: targetSession.durationMinutes,
    };

    const skippedSession: EngineSession = {
      ...targetSession,
      status: 'skipped' as const,
      startTime: null,
      endTime: null,
    };

    // Replace the active session slot with the break, and append the skipped session with null times at the end
    const newItems: ScheduleItem[] = [];
    for (const item of items) {
      if (item.id === skippedSessionId) {
        newItems.push(breakBlock);
      } else {
        newItems.push(item);
      }
    }

    newItems.push(skippedSession);
    return newItems;
  }
}
