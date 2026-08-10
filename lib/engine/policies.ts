import { EngineSession, ScheduleItem } from './types';
import { PRIORITY_WEIGHTS, CognitiveLoadLevel } from './constants';
import { timeToMinutes, addMinutes } from './time';

// --- BreakPolicy ---
export interface BreakPolicyInput {
  prevSession?: EngineSession;
  nextSession?: EngineSession;
  continuousStudyMinutes: number;
  consecutiveHeavyCount: number;
  defaultDuration: number;
}

export class BreakPolicy {
  /**
   * Calculates the adaptive break duration based on cognitive load and study history.
   * - Heavy session: longer recovery break (15 minutes).
   * - Medium session: normal break (10 minutes).
   * - Light session: short break (5 minutes).
   * - Multiple consecutive heavy sessions: force a longer recovery break (20 minutes).
   */
  static calculateBreakDuration(input: BreakPolicyInput): number {
    const { prevSession, nextSession, consecutiveHeavyCount, defaultDuration } = input;
    if (!prevSession) return 0;

    let duration = defaultDuration;

    const prevLoad = prevSession.cognitiveLoad ?? 'medium';
    if (prevLoad === 'heavy') {
      duration = 15;
    } else if (prevLoad === 'light') {
      duration = 5;
    } else {
      duration = 10;
    }

    // Force a recovery break of at least 20 minutes if consecutive heavy sessions are scheduled
    if (consecutiveHeavyCount >= 2 && nextSession?.cognitiveLoad === 'heavy') {
      duration = Math.max(duration, 20);
    }

    return duration;
  }

  /**
   * Decides if a break should be inserted to avoid excessive fragmentation.
   */
  static shouldInsertBreak(
    continuousStudyMinutes: number,
    breakInterval: number,
    nextSession?: EngineSession
  ): boolean {
    if (continuousStudyMinutes <= 0) return false;
    if (!nextSession) return false;

    // Do not insert breaks before non-study sessions (e.g., other breaks, free times)
    return continuousStudyMinutes >= breakInterval;
  }
}

// --- CompressionPolicy ---
export class CompressionPolicy {
  /**
   * Safely compresses planned session durations when available time is exceeded.
   * Compresses lower-priority sessions first (priorityWeight ascending) to protect high priorities.
   */
  static compressSessions(
    sessions: EngineSession[],
    overage: number,
    deepWorkMin: number,
    minSessionDuration: number
  ): { compressedSessions: EngineSession[]; remainingOverage: number } {
    let remainingOverage = overage;
    const result = sessions.map(s => ({ ...s }));

    // Sort to compress lower-priority flexible sessions first (skip non-adjustable or pinned sessions)
    const sortedIndices = result
      .map((session, originalIndex) => ({ session, originalIndex }))
      .filter(({ session }) => session.canAdjust !== false && !session.isPinned)
      .sort((a, b) => {
        const wA = a.session.priorityWeight ?? 50;
        const wB = b.session.priorityWeight ?? 50;
        if (wA !== wB) return wA - wB; // Lowest weight first (e.g., 25, 50, etc.)
        return b.originalIndex - a.originalIndex; // Compresses later session first for same priority
      });

    for (const { originalIndex } of sortedIndices) {
      if (remainingOverage <= 0) break;
      const session = result[originalIndex];
      const minDur = session.isDeepWork ? deepWorkMin : minSessionDuration;

      if (session.durationMinutes > minDur) {
        const canCompress = session.durationMinutes - minDur;
        const compressBy = Math.min(canCompress, remainingOverage);
        session.durationMinutes -= compressBy;
        remainingOverage -= compressBy;
      }
    }

    return { compressedSessions: result, remainingOverage };
  }
}

// --- SplitPolicy ---
export class SplitPolicy {
  /**
   * Splits a session that cannot fit completely into the remaining available time.
   * Part 1 is scaled to fit exactly today's remaining time.
   * Part 2 is generated as a carried-forward portion.
   */
  static splitSession(
    session: EngineSession,
    availableMinutes: number,
    minSessionDuration: number
  ): { part1: EngineSession; part2: EngineSession } | null {
    if (availableMinutes < minSessionDuration) {
      return null;
    }

    const totalDur = session.durationMinutes;
    const part1Dur = availableMinutes;
    const part2Dur = totalDur - part1Dur;

    if (part2Dur < minSessionDuration) {
      return null;
    }

    // Part 1: Scheduled to run in the remaining window today
    const part1: EngineSession = {
      ...session,
      id: crypto.randomUUID(),
      durationMinutes: part1Dur,
      subjectId: session.subjectId?.endsWith(' (Part 1)') ? session.subjectId : `${session.subjectId} (Part 1)`,
    };

    // Part 2: Carried forward portion
    const part2: EngineSession = {
      ...session,
      id: crypto.randomUUID(),
      durationMinutes: part2Dur,
      subjectId: session.subjectId?.endsWith(' (Part 2 - Carry Forward)') ? session.subjectId : `${session.subjectId} (Part 2 - Carry Forward)`,
      status: 'skipped',
    };

    return { part1, part2 };
  }
}

// --- CarryForwardPolicy ---
export class CarryForwardPolicy {
  /**
   * Converts a session that cannot fit today into a clean Carried Forward state.
   */
  static markAsCarriedForward(session: EngineSession): EngineSession {
    return {
      ...session,
      status: 'skipped',
      subjectId: session.subjectId?.endsWith(' (Carry Forward)')
        ? session.subjectId
        : `${session.subjectId} (Carry Forward)`,
    };
  }
}

// --- FreeTimePolicy ---
export class FreeTimePolicy {
  /**
   * Analyzes free time block duration and returns optimal activity suggestions
   * to protect student's energy, while avoiding forced work.
   */
  static getSuggestionForFreeTime(durationMinutes: number): string {
    if (durationMinutes < 15) {
      return "Quick Rest";
    }
    if (durationMinutes >= 15 && durationMinutes < 30) {
      return "Active Recall Flashcards";
    }
    if (durationMinutes >= 30 && durationMinutes < 45) {
      return "Focused Topic Revision";
    }
    if (durationMinutes >= 45 && durationMinutes <= 60) {
      return "Practice Exam Questions";
    }
    return "New Curated Study Block";
  }
}

// --- ReplanningPolicy ---
export class ReplanningPolicy {
  /**
   * Implements the dynamic recovery and fallback flow:
   * 1. Shift
   * 2. Compress
   * 3. Split
   * 4. Carry Forward
   * Only drops if everything else fails, protecting sleep and high-priority subjects.
   */
  static replanRemainingSessions(
    remainingSessions: EngineSession[],
    startTime: string,
    bedTime: string,
    deepWorkMin: number,
    minSessionDuration: number
  ): ScheduleItem[] {
    const bedTimeMinutes = timeToMinutes(bedTime);
    const currentTimeMins = timeToMinutes(startTime);

    let activeSessions = remainingSessions.map(s => ({ ...s }));
    const carriedForwardSessions: EngineSession[] = [];

    // Check if initial end time exceeds sleep/bedTime
    const totalNeeded = activeSessions.reduce((acc, s) => acc + s.durationMinutes, 0);
    const endTimeMins = currentTimeMins + totalNeeded;

    if (endTimeMins > bedTimeMinutes) {
      const overage = endTimeMins - bedTimeMinutes;
      const { compressedSessions, remainingOverage } = CompressionPolicy.compressSessions(
        activeSessions,
        overage,
        deepWorkMin,
        minSessionDuration
      );
      activeSessions = compressedSessions;

      // If overage remains, split the partially fitting sessions
      if (remainingOverage > 0 && activeSessions.length > 0) {
        let accumulated = 0;
        let splitDone = false;
        const newActive: EngineSession[] = [];

        for (let i = 0; i < activeSessions.length; i++) {
          const s = activeSessions[i];
          const startOfS = currentTimeMins + accumulated;
          const remainingToday = bedTimeMinutes - startOfS;

          if (remainingToday >= s.durationMinutes) {
            newActive.push(s);
            accumulated += s.durationMinutes;
          } else if (remainingToday >= minSessionDuration && !splitDone) {
            const splitResult = SplitPolicy.splitSession(s, remainingToday, minSessionDuration);
            if (splitResult) {
              newActive.push(splitResult.part1);
              carriedForwardSessions.push(splitResult.part2);
              accumulated += splitResult.part1.durationMinutes;
              splitDone = true;
            } else {
              carriedForwardSessions.push(CarryForwardPolicy.markAsCarriedForward(s));
            }
          } else {
            carriedForwardSessions.push(CarryForwardPolicy.markAsCarriedForward(s));
          }
        }
        activeSessions = newActive;
      }
    }

    // Chronologically position the active sessions
    const finalPlanned: ScheduleItem[] = [];
    let layoutTime = startTime;

    for (const session of activeSessions) {
      const sessionStart = layoutTime;
      const sessionEnd = addMinutes(sessionStart, session.durationMinutes);
      finalPlanned.push({
        ...session,
        startTime: sessionStart,
        endTime: sessionEnd,
      });
      layoutTime = sessionEnd;
    }

    // Append carried-forward sessions as skipped indicators
    for (const session of carriedForwardSessions) {
      finalPlanned.push({
        ...session,
        startTime: null,
        endTime: null,
      });
    }

    return finalPlanned;
  }
}
