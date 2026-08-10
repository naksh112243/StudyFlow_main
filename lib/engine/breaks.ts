import { ScheduleItem, BreakBlock, GenerateOptions, EngineSession } from './types';
import { DEFAULT_BREAK_INTERVAL, DEFAULT_BREAK_DURATION } from './constants';
import { addMinutes, timeToMinutes } from './time';
import { BreakPolicy, CompressionPolicy } from './policies';

export function insertBreaks(
  items: ScheduleItem[],
  options: GenerateOptions & { bedTime?: string }
): ScheduleItem[] {
  const result: ScheduleItem[] = [];
  const breakInterval = options.breakInterval ?? DEFAULT_BREAK_INTERVAL;
  const defaultBreakDuration = options.breakDuration ?? DEFAULT_BREAK_DURATION;
  const bedTimeStr = options.bedTime || '23:59';
  const bedTimeMinutes = timeToMinutes(bedTimeStr);
  const deepWorkMin = options.deepWorkMinDuration ?? 60;
  const minSessionDuration = 30; // MIN_SESSION_DURATION from constants

  let continuousStudyTime = 0;
  let consecutiveHeavyCount = 0;
  let currentTime = options.wakeUpTime;

  // Create a mutable copy of items so we can compress/modify remaining sessions on the fly
  const mutableItems = items.map(item => ({ ...item }));

  for (let i = 0; i < mutableItems.length; i++) {
    const item = mutableItems[i];
    const curMins = timeToMinutes(currentTime);

    // If past item, preserve as-is and advance currentTime
    if ('status' in item && (item.status === 'completed' || item.status === 'skipped')) {
      result.push(item);
      if (item.endTime) {
        currentTime = item.endTime;
      }
      continuousStudyTime = 0;
      consecutiveHeavyCount = 0;
      continue;
    }

    // If we are already at or past bedtime, we cannot schedule anything more!
    if (curMins >= bedTimeMinutes) {
      if ('status' in item && item.status === 'planned') {
        result.push({
          ...item,
          status: 'skipped',
          subjectId: item.subjectId?.endsWith(' (Carry Forward)') ? item.subjectId : `${item.subjectId} (Carry Forward)`,
          startTime: null,
          endTime: null,
        } as ScheduleItem);
      }
      continue;
    }

    if ('isBreak' in item || 'isFreeTime' in item) {
      let duration = item.durationMinutes;
      const startTime = currentTime;
      let endTime = addMinutes(startTime, duration);
      let endMins = timeToMinutes(endTime);

      // Enforce hard wall at bedtime
      if (endMins > bedTimeMinutes) {
        duration = bedTimeMinutes - curMins;
        endTime = bedTimeStr;
        endMins = bedTimeMinutes;
      }

      if (duration > 0) {
        result.push({
          ...item,
          startTime,
          endTime,
          durationMinutes: duration
        } as ScheduleItem);
        currentTime = endTime;
      }
      continuousStudyTime = 0;
      consecutiveHeavyCount = 0;
      continue;
    }

    const session = item as EngineSession;
    const prevSession = result.filter(r => !('isBreak' in r) && !('isFreeTime' in r)).pop() as EngineSession | undefined;

    // Check if we need an adaptive break BEFORE this session starts
    if (BreakPolicy.shouldInsertBreak(continuousStudyTime, breakInterval, session) && result.length > 0) {
      let breakDuration = BreakPolicy.calculateBreakDuration({
        prevSession,
        nextSession: session,
        continuousStudyMinutes: continuousStudyTime,
        consecutiveHeavyCount,
        defaultDuration: defaultBreakDuration
      });

      // Compute total remaining session duration starting from index i
      const remainingSessions: EngineSession[] = [];
      for (let j = i; j < mutableItems.length; j++) {
        if (!('isBreak' in mutableItems[j]) && !('isFreeTime' in mutableItems[j]) && !('status' in mutableItems[j] && (mutableItems[j].status === 'completed' || mutableItems[j].status === 'skipped'))) {
          remainingSessions.push(mutableItems[j] as EngineSession);
        }
      }
      const remainingSessionDurations = remainingSessions.reduce((sum, s) => sum + s.durationMinutes, 0);

      let overage = curMins + breakDuration + remainingSessionDurations - bedTimeMinutes;

      if (overage > 0) {
        // 1. Reduce/remove break
        const reduceBreakBy = Math.min(breakDuration, overage);
        breakDuration -= reduceBreakBy;
        overage -= reduceBreakBy;

        // 2. Compress remaining sessions
        if (overage > 0 && remainingSessions.length > 0) {
          const { compressedSessions, remainingOverage } = CompressionPolicy.compressSessions(
            remainingSessions,
            overage,
            deepWorkMin,
            minSessionDuration
          );
          overage = remainingOverage;

          // Map compressed sessions back to mutableItems
          let compIdx = 0;
          for (let j = i; j < mutableItems.length; j++) {
            if (!('isBreak' in mutableItems[j]) && !('isFreeTime' in mutableItems[j]) && !('status' in mutableItems[j] && (mutableItems[j].status === 'completed' || mutableItems[j].status === 'skipped'))) {
              mutableItems[j] = {
                ...mutableItems[j],
                durationMinutes: compressedSessions[compIdx].durationMinutes
              };
              compIdx++;
            }
          }
        }
      }

      if (breakDuration > 0) {
        const breakStartTime = currentTime;
        const breakEndTime = addMinutes(currentTime, breakDuration);
        result.push({
          id: crypto.randomUUID(),
          isBreak: true,
          startTime: breakStartTime,
          endTime: breakEndTime,
          durationMinutes: breakDuration
        });
        currentTime = breakEndTime;
        continuousStudyTime = 0;
        consecutiveHeavyCount = 0;
      }
    }

    // Now layout the session itself (might have been compressed above)
    const updatedCurMins = timeToMinutes(currentTime);
    if (updatedCurMins >= bedTimeMinutes) {
      result.push({
        ...session,
        status: 'skipped',
        subjectId: session.subjectId?.endsWith(' (Carry Forward)') ? session.subjectId : `${session.subjectId} (Carry Forward)`,
        startTime: null,
        endTime: null,
      } as ScheduleItem);
      continue;
    }

    const sessionDur = session.durationMinutes;
    const sessionStart = currentTime;
    const sessionEnd = addMinutes(sessionStart, sessionDur);
    const sessionEndMins = timeToMinutes(sessionEnd);

    if (sessionEndMins > bedTimeMinutes) {
      const availableMins = bedTimeMinutes - updatedCurMins;
      if (availableMins >= minSessionDuration) {
        // Can split
        const part1Dur = availableMins;
        const part2Dur = sessionDur - part1Dur;

        const part1: EngineSession = {
          ...session,
          id: crypto.randomUUID(),
          durationMinutes: part1Dur,
          subjectId: session.subjectId?.endsWith(' (Part 1)') ? session.subjectId : `${session.subjectId} (Part 1)`,
          startTime: sessionStart,
          endTime: bedTimeStr,
        };

        const part2: EngineSession = {
          ...session,
          id: crypto.randomUUID(),
          durationMinutes: part2Dur,
          subjectId: session.subjectId?.endsWith(' (Part 2 - Carry Forward)') ? session.subjectId : `${session.subjectId} (Part 2 - Carry Forward)`,
          status: 'skipped',
          startTime: null,
          endTime: null,
        };

        result.push(part1);
        mutableItems.splice(i + 1, 0, part2);
        currentTime = bedTimeStr;
      } else {
        // Cannot even fit the minimum duration, so carry the entire session forward
        result.push({
          ...session,
          status: 'skipped',
          subjectId: session.subjectId?.endsWith(' (Carry Forward)') ? session.subjectId : `${session.subjectId} (Carry Forward)`,
          startTime: null,
          endTime: null,
        } as ScheduleItem);
      }
    } else {
      result.push({
        ...session,
        startTime: sessionStart,
        endTime: sessionEnd
      });
      currentTime = sessionEnd;
      continuousStudyTime += sessionDur;

      if (session.cognitiveLoad === 'heavy') {
        consecutiveHeavyCount++;
      } else if (session.cognitiveLoad === 'light') {
        consecutiveHeavyCount = 0;
      }
    }
  }

  return result;
}

