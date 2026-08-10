import { ScheduleItem, EngineSession, GenerateOptions } from './types';
import { QualityEvaluator, QualityReport } from './QualityEvaluator';
import { insertBreaks } from './breaks';
import { addMinutes, timeToMinutes } from './time';
import { getPriorityWeight, getCognitiveLoad } from './optimizer';

export class OptimizationEngine {
  /**
   * Helper to check if a schedule is valid under the hard bedtime constraint.
   */
  private static isValidCandidate(
    schedule: ScheduleItem[],
    bedTime: string
  ): boolean {
    const bedTimeMinutes = timeToMinutes(bedTime);
    for (const item of schedule) {
      if (item.endTime && timeToMinutes(item.endTime) > bedTimeMinutes) {
        return false;
      }
    }
    return true;
  }

  /**
   * Builds a candidate schedule by laying out the given active sessions
   * and inserting adaptive breaks.
   */
  private static buildCandidateSchedule(
    sessions: EngineSession[],
    options: GenerateOptions
  ): ScheduleItem[] {
    let currentTime = options.wakeUpTime;
    const items: ScheduleItem[] = [];

    for (const session of sessions) {
      const startTime = currentTime;
      const endTime = addMinutes(startTime, session.durationMinutes);

      items.push({
        ...session,
        startTime,
        endTime,
        status: 'planned',
      });

      currentTime = endTime;
    }

    return insertBreaks(items, options);
  }

  /**
   * Core Optimization Loop.
   * Takes an initial schedule of sessions and tries small deterministic improvements
   * up to a bounded number of times (max 5 passes).
   */
  static optimize(
    initialSessions: EngineSession[],
    options: GenerateOptions & { bedTime?: string; deepWorkMinDuration?: number }
  ): {
    bestSchedule: ScheduleItem[];
    bestScore: number;
    optimizationExplanations: string[];
  } {
    const explanations: string[] = [];
    let currentSessions = [...initialSessions];
    const bedTimeStr = options.bedTime || '23:59';

    // Build initial candidate and score it
    let bestSchedule = this.buildCandidateSchedule(currentSessions, options);
    
    // In case the initial candidate violates bedtime (should not happen with safe insertBreaks, but as a double check)
    if (!this.isValidCandidate(bestSchedule, bedTimeStr)) {
      bestSchedule = bestSchedule.filter(item => !item.endTime || timeToMinutes(item.endTime) <= timeToMinutes(bedTimeStr));
    }

    let bestReport = QualityEvaluator.evaluate(bestSchedule, {
      bedTime: options.bedTime,
      deepWorkMinDuration: options.deepWorkMinDuration,
      originalSessions: initialSessions,
    });
    let bestScore = bestReport.overallScore;

    explanations.push(`[Optimizer] Starting optimization loop. Initial schedule score: ${bestScore}`);

    const maxPasses = 5;
    let improved = true;
    let pass = 1;

    while (improved && pass <= maxPasses) {
      improved = false;
      explanations.push(`[Optimizer] Pass ${pass} starting...`);

      // Strategy 1: Adjacent Swap Exploration (Swap neighboring sessions)
      for (let i = 0; i < currentSessions.length - 1; i++) {
        const copy = [...currentSessions];
        // Perform deterministic swap of neighboring elements
        const temp = copy[i];
        copy[i] = copy[i + 1];
        copy[i + 1] = temp;

        // Never violate priority order: high priority must come before low priority
        const w1 = getPriorityWeight(copy[i]);
        const w2 = getPriorityWeight(copy[i + 1]);
        if (w1 < w2) {
          continue; // Skip swaps that violate priority rules
        }

        const testSchedule = this.buildCandidateSchedule(copy, options);
        if (!this.isValidCandidate(testSchedule, bedTimeStr)) {
          continue; // REJECT invalid candidate before evaluation!
        }

        const testReport = QualityEvaluator.evaluate(testSchedule, {
          bedTime: options.bedTime,
          deepWorkMinDuration: options.deepWorkMinDuration,
          originalSessions: initialSessions,
        });

        if (testReport.overallScore > bestScore) {
          bestScore = testReport.overallScore;
          bestSchedule = testSchedule;
          bestReport = testReport;
          currentSessions = copy;
          improved = true;
          explanations.push(`[Optimizer] Improved score to ${bestScore} by swapping neighbors "${copy[i].subjectId || 'Study'}" and "${copy[i + 1].subjectId || 'Study'}". Reason: Reduced fatigue and improved cognitive balance.`);
          break; // Restart pass to consolidate improvements
        }
      }

      if (improved) {
        pass++;
        continue;
      }

      // Strategy 2: Alternate heavy/light sessions (Cognitive alternating)
      // If we have Heavy -> Heavy -> Light, try to re-order to Heavy -> Light -> Heavy
      for (let i = 0; i < currentSessions.length - 2; i++) {
        const l1 = getCognitiveLoad(currentSessions[i]);
        const l2 = getCognitiveLoad(currentSessions[i + 1]);
        const l3 = getCognitiveLoad(currentSessions[i + 2]);

        if (l1 === 'heavy' && l2 === 'heavy' && l3 !== 'heavy') {
          const copy = [...currentSessions];
          // Swap middle heavy with later light/medium
          const temp = copy[i + 1];
          copy[i + 1] = copy[i + 2];
          copy[i + 2] = temp;

          // Check priority constraint before building
          if (getPriorityWeight(copy[i + 1]) >= getPriorityWeight(copy[i + 2])) {
            const testSchedule = this.buildCandidateSchedule(copy, options);
            if (!this.isValidCandidate(testSchedule, bedTimeStr)) {
              continue; // REJECT invalid candidate before evaluation!
            }

            const testReport = QualityEvaluator.evaluate(testSchedule, {
              bedTime: options.bedTime,
              deepWorkMinDuration: options.deepWorkMinDuration,
              originalSessions: initialSessions,
            });

            if (testReport.overallScore > bestScore) {
              bestScore = testReport.overallScore;
              bestSchedule = testSchedule;
              bestReport = testReport;
              currentSessions = copy;
              improved = true;
              explanations.push(`[Optimizer] Improved score to ${bestScore} by alternating cognitive load: placed lighter session "${copy[i + 1].subjectId || 'Study'}" between heavy sessions.`);
              break;
            }
          }
        }
      }

      if (improved) {
        pass++;
        continue;
      }

      // Strategy 3: Push light sessions later to protect early deep work/heavy study
      for (let i = 0; i < currentSessions.length - 1; i++) {
        const load = getCognitiveLoad(currentSessions[i]);
        if (load === 'light') {
          // Try pushing it one position down if priority is equal
          const w1 = getPriorityWeight(currentSessions[i]);
          const w2 = getPriorityWeight(currentSessions[i + 1]);
          if (w1 === w2) {
            const copy = [...currentSessions];
            const temp = copy[i];
            copy[i] = copy[i + 1];
            copy[i + 1] = temp;

            const testSchedule = this.buildCandidateSchedule(copy, options);
            if (!this.isValidCandidate(testSchedule, bedTimeStr)) {
              continue; // REJECT invalid candidate before evaluation!
            }

            const testReport = QualityEvaluator.evaluate(testSchedule, {
              bedTime: options.bedTime,
              deepWorkMinDuration: options.deepWorkMinDuration,
              originalSessions: initialSessions,
            });

            if (testReport.overallScore > bestScore) {
              bestScore = testReport.overallScore;
              bestSchedule = testSchedule;
              bestReport = testReport;
              currentSessions = copy;
              improved = true;
              explanations.push(`[Optimizer] Improved score to ${bestScore} by pushing light session "${copy[i + 1].subjectId || 'Study'}" later to prioritize early high energy study.`);
              break;
            }
          }
        }
      }

      pass++;
    }

    explanations.push(`[Optimizer] Optimization complete. Final best score: ${bestScore}`);

    return {
      bestSchedule,
      bestScore,
      optimizationExplanations: explanations,
    };
  }
}
