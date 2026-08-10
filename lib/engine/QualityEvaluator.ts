import { ScheduleItem, EngineSession, isStudyBlock, isBreakBlock, isFreeTimeBlock, StudySessionBlock } from './types';
import { FatigueModel } from './FatigueModel';
import { TimelineAnalyzer } from './TimelineAnalyzer';
import { DistributionAnalyzer } from './DistributionAnalyzer';
import { getPriorityWeight, getCognitiveLoad } from './optimizer';
import { timeToMinutes } from './time';

export interface QualityReport {
  overallScore: number;
  prioritySatisfaction: number;
  cognitiveBalance: number;
  deepWorkProtection: number;
  breakQuality: number;
  sleepProtection: number;
  mealProtection: number;
  sessionDistribution: number;
  subjectDistribution: number;
  fatigueRisk: number;
  freeTimeUtilization: number;
  timelineEfficiency: number;
  conflictPenalties: number;
  compressionPenalties: number;
  carryForwardPenalties: number;
  droppedSessionPenalties: number;
  explanations: string[];
}

export class QualityEvaluator {
  /**
   * Evaluates the entire schedule across multiple dimensions.
   * Returns a comprehensive QualityReport with individual sub-scores and overall weighted score.
   */
  static evaluate(
    items: ScheduleItem[],
    options: {
      bedTime?: string;
      deepWorkMinDuration?: number;
      originalSessions?: EngineSession[];
    } = {}
  ): QualityReport {
    const explanations: string[] = [];
    const bedTimeStr = options.bedTime || '23:59';
    const bedTimeMinutes = timeToMinutes(bedTimeStr);
    const deepWorkMin = options.deepWorkMinDuration || 45;

    // --- 1. Conflict Penalties & Overlaps ---
    let conflictPenalty = 0;
    const sortedScheduled = items
      .filter(item => item.startTime && item.endTime)
      .sort((a, b) => timeToMinutes(a.startTime!) - timeToMinutes(b.startTime!));

    for (let i = 0; i < sortedScheduled.length - 1; i++) {
      const current = sortedScheduled[i];
      const next = sortedScheduled[i + 1];
      const currentEnd = timeToMinutes(current.endTime!);
      const nextStart = timeToMinutes(next.startTime!);
      if (currentEnd > nextStart) {
        conflictPenalty += 100;
        const currentName = isBreakBlock(current) ? 'Break' : isFreeTimeBlock(current) ? 'Free Time' : current.title || 'Session';
        const nextName = isBreakBlock(next) ? 'Break' : isFreeTimeBlock(next) ? 'Free Time' : next.title || 'Session';
        explanations.push(`[Conflict] Overlap detected between "${currentName}" and "${nextName}".`);
      }
    }
    const conflictScore = Math.max(0, 100 - conflictPenalty);

    // --- 2. Sleep Protection ---
    let sleepPenalty = 0;
    for (const item of sortedScheduled) {
      if (item.endTime) {
        const endMin = timeToMinutes(item.endTime);
        if (endMin > bedTimeMinutes) {
          sleepPenalty += 100;
          const itemName = isBreakBlock(item) ? 'Break' : isFreeTimeBlock(item) ? 'Free Time' : item.title || 'Session';
          explanations.push(`[Sleep] Sleep violation: "${itemName}" ends at ${item.endTime} which is after bed time (${bedTimeStr}).`);
        }
      }
    }
    const sleepProtectionScore = Math.max(0, 100 - sleepPenalty);

    // --- 3. Priority Satisfaction ---
    let priorityPenalty = 0;
    const studySessions = sortedScheduled.filter(isStudyBlock) as StudySessionBlock[];

    for (let i = 0; i < studySessions.length - 1; i++) {
      const currentPriority = getPriorityWeight(studySessions[i]);
      const nextPriority = getPriorityWeight(studySessions[i + 1]);
      if (currentPriority < nextPriority) {
        priorityPenalty += 30; // Out-of-priority-order penalty
        explanations.push(`[Priority] Session "${studySessions[i].subjectId || studySessions[i].title}" (Priority ${currentPriority}) scheduled before higher priority "${studySessions[i + 1].subjectId || studySessions[i + 1].title}" (Priority ${nextPriority}).`);
      }
    }
    const prioritySatisfactionScore = Math.max(0, 100 - priorityPenalty);


    // --- 4. Cognitive Balance ---
    let cognitiveBalancePenalty = 0;
    for (let i = 0; i < studySessions.length - 1; i++) {
      const curLoad = getCognitiveLoad(studySessions[i]);
      const nextLoad = getCognitiveLoad(studySessions[i + 1]);
      if (curLoad === 'heavy' && nextLoad === 'heavy') {
        cognitiveBalancePenalty += 35;
        explanations.push(`[Cognitive] Penalty: Consecutive heavy sessions without cooldown: "${studySessions[i].subjectId}" & "${studySessions[i + 1].subjectId}".`);
      }
    }
    const cognitiveBalanceScore = Math.max(0, 100 - cognitiveBalancePenalty);

    // --- 5. Deep Work Protection ---
    let deepWorkPenalty = 0;
    for (const s of studySessions) {
      if (s.isDeepWork && s.durationMinutes < deepWorkMin) {
        deepWorkPenalty += 30;
        explanations.push(`[Deep Work] Deep work session "${s.subjectId}" is too short (${s.durationMinutes} mins < required ${deepWorkMin} mins).`);
      }
    }
    const deepWorkProtectionScore = Math.max(0, 100 - deepWorkPenalty);

    // --- 6. Break Quality ---
    let breakPenalty = 0;
    let continuousStudy = 0;
    let breakFound = false;

    for (const item of items) {
      if (isBreakBlock(item) || isFreeTimeBlock(item)) {
        continuousStudy = 0;
        if (isBreakBlock(item)) breakFound = true;
      } else {
        continuousStudy += item.durationMinutes;
        if (continuousStudy > 90) {
          breakPenalty += 35;
          explanations.push(`[Breaks] Penalty: Long study block of ${continuousStudy} mins without a break.`);
        }
      }
    }
    if (!breakFound && studySessions.length > 2) {
      breakPenalty += 20;
      explanations.push(`[Breaks] Penalty: No breaks scheduled in a multi-session study day.`);
    }
    const breakQualityScore = Math.max(0, 100 - breakPenalty);

    // --- 7. Meal Protection ---
    // Standard lunch 12:00-13:30 (720-810 mins), dinner 19:00-20:30 (1140-1230 mins)
    let mealPenalty = 0;
    for (const session of studySessions) {
      if (session.startTime && session.endTime) {
        const start = timeToMinutes(session.startTime);
        const end = timeToMinutes(session.endTime);
        const lunchMid = 765; // 12:45
        const dinnerMid = 1185; // 19:45
        if (start < lunchMid && end > lunchMid) {
          mealPenalty += 25;
          explanations.push(`[Meals] Warning: Study session "${session.subjectId}" blocks standard lunch time (12:45).`);
        }
        if (start < dinnerMid && end > dinnerMid) {
          mealPenalty += 25;
          explanations.push(`[Meals] Warning: Study session "${session.subjectId}" blocks standard dinner time (19:45).`);
        }
      }
    }
    const mealProtectionScore = Math.max(0, 100 - mealPenalty);

    // --- 8. Session & Subject Distribution ---
    const distResult = DistributionAnalyzer.analyzeDistribution(items);
    explanations.push(...distResult.explanations);

    // --- 9. Fatigue Risk ---
    const fatigueResult = FatigueModel.analyzeFatigue(items);
    explanations.push(...fatigueResult.explanations);
    const fatigueScore = Math.max(0, 100 - fatigueResult.fatigueRiskPenalty);

    // --- 10. Free Time Utilization & Suggestions ---
    let freeTimeUtilizationScore = 100;
    let unusedFreeTimePenalty = 0;
    for (const item of items) {
      if ('isFreeTime' in item && item.isFreeTime) {
        if (item.durationMinutes >= 15 && item.durationMinutes <= 60) {
          // Free time is optimal for suggestions, this is rewarded
          freeTimeUtilizationScore = Math.min(100, freeTimeUtilizationScore + 5);
        } else if (item.durationMinutes > 60) {
          unusedFreeTimePenalty += 10;
        }
      }
    }
    freeTimeUtilizationScore = Math.max(0, freeTimeUtilizationScore - unusedFreeTimePenalty);

    // --- 11. Timeline Efficiency ---
    const timelineResult = TimelineAnalyzer.analyzeTimeline(items);
    explanations.push(...timelineResult.explanations);

    // --- 12. Compression, Carry Forward, & Dropped Session Penalties ---
    let compressionPenalty = 0;
    let carryForwardPenalty = 0;
    let droppedPenalty = 0;

    const originalSessions = options.originalSessions || [];
    const activeSessionIds = new Set(studySessions.map(s => s.id));
    const allItemsIds = new Set(items.map(item => 'id' in item ? item.id : ''));

    // Check skipped/carried forward or completely dropped sessions
    for (const orig of originalSessions) {
      const currentSessionState = items.find(item => 'id' in item && item.id === orig.id) as EngineSession | undefined;
      
      if (!allItemsIds.has(orig.id)) {
        droppedPenalty += 50;
        explanations.push(`[Dropped] Penalty: Original session "${orig.subjectId || 'Study'}" was dropped entirely from the schedule.`);
      } else if (currentSessionState && (currentSessionState.status === 'skipped' || !currentSessionState.startTime)) {
        carryForwardPenalty += 20;
        explanations.push(`[Carry Forward] Session "${orig.subjectId || 'Study'}" was carried forward/skipped.`);
      } else if (currentSessionState) {
        // Compare durations to calculate compression
        if (currentSessionState.durationMinutes < orig.durationMinutes) {
          const diff = orig.durationMinutes - currentSessionState.durationMinutes;
          compressionPenalty += diff * 1.5;
          explanations.push(`[Compression] Session "${orig.subjectId}" was compressed by ${diff} minutes.`);
        }
      }
    }

    const compressionScore = Math.max(0, 100 - compressionPenalty);
    const carryForwardScore = Math.max(0, 100 - carryForwardPenalty);
    const droppedScore = Math.max(0, 100 - droppedPenalty);

    // --- 13. Overall Score Calculation ---
    // Weighted combination of the 15 dimensions
    const weights = {
      conflict: 0.15,
      sleep: 0.12,
      priority: 0.12,
      cognitive: 0.08,
      deepWork: 0.08,
      breaks: 0.08,
      meals: 0.05,
      subjectDistribution: 0.06,
      fatigue: 0.08,
      freeTime: 0.04,
      timeline: 0.06,
      compression: 0.03,
      carryForward: 0.03,
      dropped: 0.02,
    };

    const overallScore = Math.round(
      conflictScore * weights.conflict +
      sleepProtectionScore * weights.sleep +
      prioritySatisfactionScore * weights.priority +
      cognitiveBalanceScore * weights.cognitive +
      deepWorkProtectionScore * weights.deepWork +
      breakQualityScore * weights.breaks +
      mealProtectionScore * weights.meals +
      distResult.score * weights.subjectDistribution +
      fatigueScore * weights.fatigue +
      freeTimeUtilizationScore * weights.freeTime +
      timelineResult.score * weights.timeline +
      compressionScore * weights.compression +
      carryForwardScore * weights.carryForward +
      droppedScore * weights.dropped
    );

    return {
      overallScore,
      prioritySatisfaction: Math.round(prioritySatisfactionScore),
      cognitiveBalance: Math.round(cognitiveBalanceScore),
      deepWorkProtection: Math.round(deepWorkProtectionScore),
      breakQuality: Math.round(breakQualityScore),
      sleepProtection: Math.round(sleepProtectionScore),
      mealProtection: Math.round(mealProtectionScore),
      sessionDistribution: Math.round(timelineResult.score), // Re-use timeline analyzer score
      subjectDistribution: Math.round(distResult.score),
      fatigueRisk: Math.round(fatigueScore),
      freeTimeUtilization: Math.round(freeTimeUtilizationScore),
      timelineEfficiency: Math.round(timelineResult.score),
      conflictPenalties: Math.round(conflictScore),
      compressionPenalties: Math.round(compressionScore),
      carryForwardPenalties: Math.round(carryForwardScore),
      droppedSessionPenalties: Math.round(droppedScore),
      explanations,
    };
  }
}
