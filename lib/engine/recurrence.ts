import { EngineSession, GenerateOptions, ScheduleItem, FixedBlockItem } from './types';
import { addMinutes, getDuration, timeToMinutes } from './time';
import { insertBreaks } from './breaks';
import { optimizeSessionOrder } from './optimizer';
import { OptimizationEngine } from './OptimizationEngine';
import { enforceBedTimeInvariant } from './validation';

export interface RecurrenceRule {
  id: string;
  frequency: 'once' | 'daily' | 'weekly' | 'weekdays' | 'monthly' | 'yearly' | 'custom_days' | 'custom_weeks';
  interval?: number; // e.g. every X days/weeks/months
  daysOfWeek?: number[]; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  startDate?: string; // YYYY-MM-DD
  until?: string; // YYYY-MM-DD
  count?: number;
}

export interface ScheduleException {
  id: string;
  scheduleBlockId: string;
  exceptionType: 'skip' | 'replace';
  originalDate: string; // YYYY-MM-DD
  replacementSubjectId?: string | null;
  replacementStartTime?: string | null;
  replacementEndTime?: string | null;
}

// Extend existing types with recurrence fields
export interface RecurrentEngineSession extends EngineSession {
  recurrenceRule?: RecurrenceRule;
  exceptions?: ScheduleException[];
}

/**
 * Checks whether a recurring session should occur on a given date (YYYY-MM-DD)
 * taking timezone into account.
 */
export function shouldOccurOnDate(
  session: RecurrentEngineSession,
  dateStr: string,
  timezone: string = 'UTC'
): boolean {
  // Parse target date
  const [yStr, mStr, dStr] = dateStr.split('-');
  const targetYear = parseInt(yStr, 10);
  const targetMonth = parseInt(mStr, 10);
  const targetDay = parseInt(dStr, 10);

  const targetDate = new Date(Date.UTC(targetYear, targetMonth - 1, targetDay));
  const targetDayOfWeek = targetDate.getUTCDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday

  const rule = session.recurrenceRule;

  // Handle exceptions first
  if (session.exceptions) {
    const exception = session.exceptions.find((e) => e.originalDate === dateStr);
    if (exception) {
      if (exception.exceptionType === 'skip') {
        return false;
      }
      // Replacement exceptions are handled in generation time
    }
  }

  // If no rule, legacy default is to occur every day
  if (!rule) {
    return true;
  }

  // Check UNTIL date bounds
  if (rule.until) {
    const [uY, uM, uD] = rule.until.split('-');
    const untilDate = new Date(Date.UTC(parseInt(uY, 10), parseInt(uM, 10) - 1, parseInt(uD, 10)));
    if (targetDate.getTime() > untilDate.getTime()) {
      return false;
    }
  }

  // Calculate start date bounds
  const ruleStartDateStr = rule.startDate || '1970-01-01';
  const [sY, sM, sD] = ruleStartDateStr.split('-');
  const ruleStartDate = new Date(Date.UTC(parseInt(sY, 10), parseInt(sM, 10) - 1, parseInt(sD, 10)));

  if (targetDate.getTime() < ruleStartDate.getTime()) {
    return false;
  }

  const frequency = rule.frequency;
  const interval = rule.interval || 1;

  switch (frequency) {
    case 'once':
      return dateStr === ruleStartDateStr;

    case 'daily': {
      const diffTime = targetDate.getTime() - ruleStartDate.getTime();
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      return diffDays >= 0 && diffDays % interval === 0;
    }

    case 'weekdays':
      return [1, 2, 3, 4, 5].includes(targetDayOfWeek);

    case 'weekly': {
      const days = rule.daysOfWeek || [ruleStartDate.getUTCDay()];
      if (!days.includes(targetDayOfWeek)) {
        return false;
      }

      // Calculate week interval based on alignment of Sundays
      const ruleStartWeekDay = ruleStartDate.getUTCDay();
      const ruleStartSunday = new Date(ruleStartDate.getTime() - ruleStartWeekDay * 24 * 60 * 60 * 1000);
      const targetSunday = new Date(targetDate.getTime() - targetDayOfWeek * 24 * 60 * 60 * 1000);
      const diffWeeks = Math.round((targetSunday.getTime() - ruleStartSunday.getTime()) / (1000 * 60 * 60 * 24 * 7));

      return diffWeeks >= 0 && diffWeeks % interval === 0;
    }

    case 'monthly': {
      const ruleDay = ruleStartDate.getUTCDate();
      if (targetDay !== ruleDay) {
        return false;
      }
      const diffMonths = (targetYear - ruleStartDate.getUTCFullYear()) * 12 + (targetMonth - 1 - ruleStartDate.getUTCMonth());
      return diffMonths >= 0 && diffMonths % interval === 0;
    }

    case 'yearly': {
      const ruleMonth = ruleStartDate.getUTCMonth() + 1;
      const ruleDay = ruleStartDate.getUTCDate();
      if (targetMonth !== ruleMonth || targetDay !== ruleDay) {
        return false;
      }
      const diffYears = targetYear - ruleStartDate.getUTCFullYear();
      return diffYears >= 0 && diffYears % interval === 0;
    }

    case 'custom_days': {
      const diffTime = targetDate.getTime() - ruleStartDate.getTime();
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      return diffDays >= 0 && diffDays % interval === 0;
    }

    case 'custom_weeks': {
      const days = rule.daysOfWeek || [ruleStartDate.getUTCDay()];
      if (!days.includes(targetDayOfWeek)) {
        return false;
      }

      const ruleStartWeekDay = ruleStartDate.getUTCDay();
      const ruleStartSunday = new Date(ruleStartDate.getTime() - ruleStartWeekDay * 24 * 60 * 60 * 1000);
      const targetSunday = new Date(targetDate.getTime() - targetDayOfWeek * 24 * 60 * 60 * 1000);
      const diffWeeks = Math.round((targetSunday.getTime() - ruleStartSunday.getTime()) / (1000 * 60 * 60 * 24 * 7));

      return diffWeeks >= 0 && diffWeeks % interval === 0;
    }

    default:
      return true;
  }
}

/**
 * Recurrence Engine to dynamically generate occurrences for a given date
 * and manage rules and exceptions.
 */
export class RecurrenceEngine {
  /**
   * Generates timezone-aware schedule occurrences for a specific date
   */
  generateOccurrences(
    sessions: RecurrentEngineSession[],
    dateStr: string,
    options: GenerateOptions,
    timezone: string = 'UTC'
  ): ScheduleItem[] {
    // Filter sessions that occur on the specified date
    const occurringSessions = sessions.filter((s) => shouldOccurOnDate(s, dateStr, timezone));

    // Determine target day of week for fixed block filtering
    const [yStr, mStr, dStr] = dateStr.split('-');
    const targetDate = new Date(Date.UTC(parseInt(yStr, 10), parseInt(mStr, 10) - 1, parseInt(dStr, 10)));
    const targetDayOfWeek = targetDate.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat

    const activeFixedBlocks = (options.fixedBlocks || []).filter((fb) => {
      if (!fb.repeatDays || fb.repeatDays.length === 0) return true;
      return fb.repeatDays.includes(targetDayOfWeek);
    });

    const fixedBlockItems: FixedBlockItem[] = activeFixedBlocks.map((fb) => ({
      id: fb.id || crypto.randomUUID(),
      isFixedBlock: true,
      title: fb.title,
      startTime: fb.startTime,
      endTime: fb.endTime,
      durationMinutes: getDuration(fb.startTime, fb.endTime),
      color: fb.color,
      icon: fb.icon,
      isLocked: true,
    }));

    if (occurringSessions.length === 0 && fixedBlockItems.length === 0) {
      return [];
    }

    let currentTime = options.wakeUpTime || '08:00';

    const result: ScheduleItem[] = occurringSessions.map((session) => {
      let currentSubjectId = session.subjectId;
      let startTime = session.startTime;
      let endTime = session.endTime;
      let durationMinutes = session.durationMinutes;

      // Check for replacement exception
      if (session.exceptions) {
        const exception = session.exceptions.find((e) => e.originalDate === dateStr);
        if (exception && exception.exceptionType === 'replace') {
          if (exception.replacementSubjectId !== undefined) {
            currentSubjectId = exception.replacementSubjectId;
          }
          if (exception.replacementStartTime && exception.replacementEndTime) {
            startTime = exception.replacementStartTime;
            endTime = exception.replacementEndTime;
            durationMinutes = getDuration(startTime, endTime);
          }
        }
      }

      // If startTime is missing, lay it out sequentially from the current time cursor
      if (!startTime) {
        startTime = currentTime;
        endTime = addMinutes(startTime, durationMinutes);
        currentTime = endTime;
      } else {
        if (!endTime) {
          endTime = addMinutes(startTime, durationMinutes);
        }
        currentTime = endTime;
      }

      return {
        ...session,
        id: crypto.randomUUID(), // Ensure new unique occurrence ID
        subjectId: currentSubjectId,
        startTime,
        endTime,
        durationMinutes,
        status: 'planned',
        canAdjust: session.canAdjust ?? true,
      } as ScheduleItem;
    });

    const combined: ScheduleItem[] = [...result, ...fixedBlockItems];

    // Sort chronologically by start time
    const sorted = combined.sort((a, b) => {
      const aTime = a.startTime || '00:00';
      const bTime = b.startTime || '00:00';
      return timeToMinutes(aTime) - timeToMinutes(bTime);
    });

    const bedTime = options?.bedTime || options?.sleepTime;
    if (bedTime) {
      return enforceBedTimeInvariant(sorted, bedTime);
    }

    return sorted;
  }

  /**
   * Helper to add/update a recurrence rule to an engine session
   */
  createRule(session: RecurrentEngineSession, rule: Omit<RecurrenceRule, 'id'>): RecurrentEngineSession {
    const d = new Date();
    const localDateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const newRule: RecurrenceRule = {
      ...rule,
      id: crypto.randomUUID(),
      startDate: rule.startDate || localDateStr,
    };

    return {
      ...session,
      recurrenceRule: newRule,
    };
  }

  /**
   * Helper to remove recurrence (i.e. make session run once/legacy)
   */
  deleteRule(session: RecurrentEngineSession): RecurrentEngineSession {
    const { recurrenceRule, ...rest } = session;
    return rest;
  }
}

export const recurrenceEngine = new RecurrenceEngine();
