import { ScheduleItem } from './types';
import { 
  timeToMinutes, 
  addMinutes, 
  normalizeTimeline, 
  detectOverlap, 
  minutesToTime,
  getDuration 
} from './time';

const SUPPORTED_FREQUENCIES = [
  'once',
  'daily',
  'weekly',
  'weekdays',
  'monthly',
  'yearly',
  'custom_days',
  'custom_weeks',
];

/**
 * Validates untrusted input object to prevent prototype pollution and malformed payloads.
 */
export function isSafeObject(obj: unknown): obj is Record<string, unknown> {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    return false;
  }
  const keys = Object.getOwnPropertyNames(obj);
  for (const key of keys) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return false;
    }
  }
  return true;
}

/**
 * Validates time in HH:mm format.
 */
export function isValidTime(time: unknown): boolean {
  if (typeof time !== 'string') return false;
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  return timePattern.test(time);
}

/**
 * Validates theme.
 */
export function isValidTheme(theme: unknown): boolean {
  return theme === 'light' || theme === 'dark' || theme === 'natural';
}

/**
 * Validates timezone.
 */
export function isValidTimezone(timezone: unknown): boolean {
  if (typeof timezone !== 'string' || !timezone.trim()) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Gets or computes the end time of a session.
 */
export function getOrComputeEndTime(
  startTime: string | null,
  endTime: string | null,
  durationMinutes: number
): string | null {
  if (endTime) return endTime;
  if (!startTime || typeof durationMinutes !== 'number' || durationMinutes < 0) return null;
  return addMinutes(startTime, durationMinutes);
}

/**
 * Validates a generated timeline of scheduled items, with support for midnight crossing.
 */
export function validateSchedule(
  items: ScheduleItem[],
  timetableName = 'Schedule',
  bedTime?: string
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!items || !Array.isArray(items) || items.length === 0) {
    return { valid: true, errors };
  }

  // 1. Basic structural validity and missing fields checks
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const isBreak = 'isBreak' in item && item.isBreak;
    const isFreeTime = 'isFreeTime' in item && item.isFreeTime;
    const itemName = isBreak ? 'Break' : isFreeTime ? 'Free Time' : (('subjectId' in item && item.subjectId) || `Session at index ${i}`);

    if (!item.startTime) {
      errors.push(`Item "${itemName}" at index ${i} is missing startTime.`);
      continue;
    }

    const computedEndTime =
      item.endTime ||
      (typeof item.durationMinutes === 'number' ? addMinutes(item.startTime, item.durationMinutes) : null);

    if (!computedEndTime) {
      errors.push(`Item "${itemName}" at index ${i} is missing endTime and could not compute it.`);
      continue;
    }

    const rawStart = timeToMinutes(item.startTime);
    const rawEnd = timeToMinutes(computedEndTime);
    const dur = typeof item.durationMinutes === 'number' ? item.durationMinutes : 0;

    // Check invalid duration
    let actualDur = rawEnd - rawStart;
    if (actualDur < 0) {
      actualDur += 1440;
    }
    if (actualDur <= 0 && dur <= 0) {
      errors.push(`Item "${itemName}" at index ${i} has invalid duration (startTime >= endTime).`);
    }

    // Hard wall bedtime validation
    if (bedTime) {
      const bedTimeMinutes = timeToMinutes(bedTime);
      if (rawEnd > bedTimeMinutes) {
        errors.push(`Item "${itemName}" violates bedtime constraint: ends at ${computedEndTime} which is after bed time (${bedTime}).`);
      }
    }
  }

  // 2. Delegate to central normalized timeline overlap detection
  const normalized = normalizeTimeline(items);
  const overlapErrors = detectOverlap(normalized, timetableName);
  errors.push(...overlapErrors);

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Enforces the sleep/bedTime hard wall invariant on the generated schedule.
 * Any study sessions, breaks, or free time blocks exceeding bedtime are truncated,
 * compressed, split, or carried forward.
 */
export function enforceBedTimeInvariant(items: ScheduleItem[], bedTime: string): ScheduleItem[] {
  const bedTimeMinutes = timeToMinutes(bedTime);
  const result: ScheduleItem[] = [];

  for (const item of items) {
    if (!item.startTime) {
      result.push(item);
      continue;
    }
    const startMins = timeToMinutes(item.startTime);
    if (startMins >= bedTimeMinutes) {
      if ('status' in item) {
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
    const endMins = timeToMinutes(item.endTime!);
    if (endMins > bedTimeMinutes) {
      if ('status' in item && item.status === 'planned') {
        const availableMins = bedTimeMinutes - startMins;
        if (availableMins >= 30) { // MIN_SESSION_DURATION is 30
          const part1Dur = availableMins;
          const part2Dur = item.durationMinutes - part1Dur;
          result.push({
            ...item,
            id: crypto.randomUUID(),
            durationMinutes: part1Dur,
            subjectId: item.subjectId?.endsWith(' (Part 1)') ? item.subjectId : `${item.subjectId} (Part 1)`,
            startTime: item.startTime,
            endTime: bedTime,
          } as ScheduleItem);
          result.push({
            ...item,
            id: crypto.randomUUID(),
            durationMinutes: part2Dur,
            subjectId: item.subjectId?.endsWith(' (Part 2 - Carry Forward)') ? item.subjectId : `${item.subjectId} (Part 2 - Carry Forward)`,
            status: 'skipped',
            startTime: null,
            endTime: null,
          } as ScheduleItem);
        } else {
          result.push({
            ...item,
            status: 'skipped',
            subjectId: item.subjectId?.endsWith(' (Carry Forward)') ? item.subjectId : `${item.subjectId} (Carry Forward)`,
            startTime: null,
            endTime: null,
          } as ScheduleItem);
        }
      } else {
        // Break or free time: just truncate
        const duration = bedTimeMinutes - startMins;
        if (duration > 0) {
          result.push({
            ...item,
            endTime: bedTime,
            durationMinutes: duration,
          } as ScheduleItem);
        }
      }
    } else {
      result.push(item);
    }
  }
  return result;
}

/**
 * Checks whether the study day is completed.
 */
export function isDayCompleted(items: ScheduleItem[]): boolean {
  if (!items || items.length === 0) return false;
  return !items.some((item) => 'status' in item && item.status === 'planned');
}

/**
 * Validates recurrence rules.
 */
export function validateRecurrence(rule: unknown, sessionName: string, timetableName: string): string[] {
  const errors: string[] = [];
  if (!isSafeObject(rule)) {
    errors.push(`Recurrence rule in session "${sessionName}" in timetable "${timetableName}" is corrupted.`);
    return errors;
  }
  if (typeof rule.id !== 'string' || !rule.id.trim()) {
    errors.push(`Recurrence rule in session "${sessionName}" in timetable "${timetableName}" is missing an ID.`);
  }
  if (typeof rule.frequency !== 'string' || !SUPPORTED_FREQUENCIES.includes(rule.frequency)) {
    errors.push(`Recurrence rule in session "${sessionName}" in timetable "${timetableName}" has an unsupported frequency: "${String(rule.frequency)}".`);
  }
  if (rule.daysOfWeek !== undefined && rule.daysOfWeek !== null) {
    if (!Array.isArray(rule.daysOfWeek) || rule.daysOfWeek.some((d: unknown) => typeof d !== 'number' || d < 0 || d > 6)) {
      errors.push(`Recurrence rule in session "${sessionName}" in timetable "${timetableName}" has an invalid daysOfWeek array.`);
    }
  }
  if (rule.interval !== undefined && rule.interval !== null) {
    if (typeof rule.interval !== 'number' || rule.interval <= 0 || !Number.isInteger(rule.interval)) {
      errors.push(`Recurrence rule in session "${sessionName}" in timetable "${timetableName}" has an invalid interval.`);
    }
  }
  if (rule.startDate !== undefined && rule.startDate !== null && typeof rule.startDate !== 'string') {
    errors.push(`Recurrence rule in session "${sessionName}" in timetable "${timetableName}" has an invalid startDate.`);
  }
  if (rule.until !== undefined && rule.until !== null && typeof rule.until !== 'string') {
    errors.push(`Recurrence rule in session "${sessionName}" in timetable "${timetableName}" has an invalid until date.`);
  }
  return errors;
}

/**
 * Validates schedule exceptions.
 */
export function validateExceptions(exceptions: unknown, sessionName: string): string[] {
  const errors: string[] = [];
  if (!Array.isArray(exceptions)) {
    errors.push(`Session "${sessionName}" contains an invalid exceptions list.`);
    return errors;
  }
  for (let eIdx = 0; eIdx < exceptions.length; eIdx++) {
    const ex = exceptions[eIdx];
    if (!isSafeObject(ex)) {
      errors.push(`Exception at index ${eIdx} in session "${sessionName}" is corrupted.`);
      continue;
    }
    if (typeof ex.date !== 'string') {
      errors.push(`Exception at index ${eIdx} in session "${sessionName}" is missing a valid date.`);
    }
    if (typeof ex.isSkipped !== 'boolean') {
      errors.push(`Exception at index ${eIdx} in session "${sessionName}" is missing isSkipped flag.`);
    }
    if (ex.adjustedStartTime !== undefined && ex.adjustedStartTime !== null && !isValidTime(ex.adjustedStartTime)) {
      errors.push(`Exception at index ${eIdx} in session "${sessionName}" has an invalid adjusted start time.`);
    }
  }
  return errors;
}

/**
 * Validates a list of original sessions.
 */
export function validateOriginalSessions(sessions: unknown, timetableName: string): string[] {
  const errors: string[] = [];
  if (!Array.isArray(sessions)) {
    errors.push(`Timetable "${timetableName}" contains an invalid sessions list.`);
    return errors;
  }

  const sessionIds = new Set<string>();
  const sessionsWithTime: Record<string, unknown>[] = [];

  for (let sIdx = 0; sIdx < sessions.length; sIdx++) {
    const s = sessions[sIdx];
    if (!isSafeObject(s)) {
      errors.push(`Session at index ${sIdx} in timetable "${timetableName}" is corrupted.`);
      continue;
    }

    if (typeof s.id !== 'string' || !s.id.trim()) {
      errors.push(`Session at index ${sIdx} in timetable "${timetableName}" is missing a unique identifier.`);
      continue;
    }

    if (sessionIds.has(s.id)) {
      errors.push(`Duplicate session ID "${s.id}" detected in timetable "${timetableName}".`);
    }
    sessionIds.add(s.id);

    const sessionName = s.subjectId || `Session "${s.id}"`;

    if (s.subjectId !== null && typeof s.subjectId !== 'string') {
      errors.push(`Session "${s.id}" in timetable "${timetableName}" has an invalid subject identifier.`);
    }

    if (s.startTime !== null && s.startTime !== undefined && !isValidTime(s.startTime)) {
      errors.push(`Session "${s.id}" in timetable "${timetableName}" has an invalid start time: "${s.startTime}".`);
    }

    if (s.endTime !== null && s.endTime !== undefined && !isValidTime(s.endTime)) {
      errors.push(`Session "${s.id}" in timetable "${timetableName}" has an invalid end time: "${s.endTime}".`);
    }

    if (typeof s.durationMinutes !== 'number' || s.durationMinutes < 0 || !Number.isInteger(s.durationMinutes)) {
      errors.push(`Session "${s.id}" in timetable "${timetableName}" has an invalid duration minutes: "${s.durationMinutes}".`);
    }

    if (s.status !== 'planned' && s.status !== 'completed' && s.status !== 'skipped') {
      errors.push(`Session "${s.id}" in timetable "${timetableName}" has an unsupported status: "${s.status}".`);
    }

    // Minimum / Maximum validations
    if (s.minimumDailyMinutes !== undefined && s.minimumDailyMinutes !== null) {
      const min = s.minimumDailyMinutes;
      if (typeof min !== 'number' || Number.isNaN(min) || min < 0 || min > 1440 || !Number.isInteger(min)) {
        errors.push(`Session "${s.id}" in timetable "${timetableName}" has an invalid minimum daily minutes.`);
      }
    }

    if (s.maximumDailyMinutes !== undefined && s.maximumDailyMinutes !== null) {
      const max = s.maximumDailyMinutes;
      if (typeof max !== 'number' || Number.isNaN(max) || max <= 0 || max > 1440 || !Number.isInteger(max)) {
        errors.push(`Session "${s.id}" in timetable "${timetableName}" has an invalid maximum daily minutes.`);
      }
    }

    if (
      s.minimumDailyMinutes !== undefined && s.minimumDailyMinutes !== null &&
      s.maximumDailyMinutes !== undefined && s.maximumDailyMinutes !== null &&
      s.minimumDailyMinutes > s.maximumDailyMinutes
    ) {
      errors.push(`Session "${s.id}" in timetable "${timetableName}" has minimum daily minutes (${s.minimumDailyMinutes}) exceeding maximum daily minutes (${s.maximumDailyMinutes}).`);
    }

    // Recurrence & Exceptions
    if (s.recurrenceRule !== undefined && s.recurrenceRule !== null) {
      errors.push(...validateRecurrence(s.recurrenceRule, sessionName, timetableName));
    }

    if (s.exceptions !== undefined && s.exceptions !== null) {
      errors.push(...validateExceptions(s.exceptions, sessionName));
    }

    if (s.canAdjust !== undefined && typeof s.canAdjust !== 'boolean') {
      errors.push(`Session "${s.id}" in timetable "${timetableName}" has invalid canAdjust value.`);
    }

    if (s.isPinned !== undefined && typeof s.isPinned !== 'boolean') {
      errors.push(`Session "${s.id}" in timetable "${timetableName}" has invalid isPinned value.`);
    }

    if (s.startTime) {
      sessionsWithTime.push(s);
    }
  }

  // Check overlaps using NormalizedTimeline from time.ts
  const timeline = normalizeTimeline(sessionsWithTime);
  errors.push(...detectOverlap(timeline, timetableName));

  return errors;
}

/**
 * Validates today's items.
 */
export function validateTodayItems(items: unknown, timetableName: string): string[] {
  const errors: string[] = [];
  if (!Array.isArray(items)) {
    errors.push(`Timetable "${timetableName}" contains an invalid todayItems list.`);
    return errors;
  }

  const todayItemIds = new Set<string>();
  const itemsWithTime: Record<string, unknown>[] = [];

  for (let itemIdx = 0; itemIdx < items.length; itemIdx++) {
    const item = items[itemIdx];
    if (!isSafeObject(item)) {
      errors.push(`Schedule item at index ${itemIdx} in timetable "${timetableName}" is corrupted.`);
      continue;
    }

    if (typeof item.id !== 'string' || !item.id.trim()) {
      errors.push(`Schedule item at index ${itemIdx} in timetable "${timetableName}" is missing an ID.`);
      continue;
    }

    if (todayItemIds.has(item.id)) {
      errors.push(`Duplicate schedule item ID "${item.id}" in active schedule for timetable "${timetableName}".`);
    }
    todayItemIds.add(item.id);

    if ('isBreak' in item) {
      if (item.isBreak !== true) {
        errors.push(`Break item "${item.id}" has an invalid isBreak property.`);
      }
      if (!isValidTime(item.startTime)) {
        errors.push(`Break item "${item.id}" has invalid startTime: "${String(item.startTime)}".`);
      }
      if (!isValidTime(item.endTime)) {
        errors.push(`Break item "${item.id}" has invalid endTime: "${String(item.endTime)}".`);
      }
      if (typeof item.durationMinutes !== 'number' || item.durationMinutes < 0) {
        errors.push(`Break item "${item.id}" has an invalid duration: "${String(item.durationMinutes)}".`);
      }
    } else if ('isFreeTime' in item) {
      if (item.isFreeTime !== true) {
        errors.push(`Free time item "${item.id}" has an invalid isFreeTime property.`);
      }
      if (!isValidTime(item.startTime)) {
        errors.push(`Free time item "${item.id}" has invalid startTime: "${String(item.startTime)}".`);
      }
      if (!isValidTime(item.endTime)) {
        errors.push(`Free time item "${item.id}" has invalid endTime: "${String(item.endTime)}".`);
      }
      if (typeof item.durationMinutes !== 'number' || item.durationMinutes < 0) {
        errors.push(`Free time item "${item.id}" has an invalid duration: "${String(item.durationMinutes)}".`);
      }
    } else {
      if (item.status !== 'planned' && item.status !== 'completed' && item.status !== 'skipped') {
        errors.push(`Session item "${item.id}" has an invalid status: "${String(item.status)}".`);
      }
      if (item.startTime !== null && item.startTime !== undefined && !isValidTime(item.startTime)) {
        errors.push(`Session item "${item.id}" has an invalid start time: "${String(item.startTime)}".`);
      }
      if (item.endTime !== null && item.endTime !== undefined && !isValidTime(item.endTime)) {
        errors.push(`Session item "${item.id}" has an invalid end time: "${String(item.endTime)}".`);
      }
      if (typeof item.durationMinutes !== 'number' || item.durationMinutes < 0) {
        errors.push(`Session item "${item.id}" has an invalid duration minutes: "${String(item.durationMinutes)}".`);
      }
    }

    if (item.startTime) {
      itemsWithTime.push(item);
    }
  }

  // Check overlaps using NormalizedTimeline from time.ts
  const timeline = normalizeTimeline(itemsWithTime);
  errors.push(...detectOverlap(timeline, timetableName));

  return errors;
}

/**
 * Validates fixed blocks list for a timetable.
 */
export function validateFixedBlocks(fixedBlocks: unknown, timetableName: string): string[] {
  const errors: string[] = [];
  if (fixedBlocks === undefined || fixedBlocks === null) return errors;
  if (!Array.isArray(fixedBlocks)) {
    errors.push(`Timetable "${timetableName}" has an invalid fixedBlocks list.`);
    return errors;
  }

  const blockIds = new Set<string>();
  const blocksWithTime: Record<string, unknown>[] = [];

  for (let idx = 0; idx < fixedBlocks.length; idx++) {
    const fb = fixedBlocks[idx];
    if (!isSafeObject(fb)) {
      errors.push(`Fixed block at index ${idx} in timetable "${timetableName}" is corrupted.`);
      continue;
    }

    if (typeof fb.id !== 'string' || !fb.id.trim()) {
      errors.push(`Fixed block at index ${idx} in timetable "${timetableName}" is missing an ID.`);
    } else {
      if (blockIds.has(fb.id)) {
        errors.push(`Duplicate fixed block ID "${fb.id}" in timetable "${timetableName}".`);
      }
      blockIds.add(fb.id);
    }

    if (typeof fb.title !== 'string' || !fb.title.trim()) {
      errors.push(`Fixed block "${fb.id || idx}" in timetable "${timetableName}" is missing a valid title.`);
    }

    if (!isValidTime(fb.startTime)) {
      errors.push(`Fixed block "${fb.title || fb.id}" in timetable "${timetableName}" has an invalid start time: "${String(fb.startTime)}".`);
    }

    if (!isValidTime(fb.endTime)) {
      errors.push(`Fixed block "${fb.title || fb.id}" in timetable "${timetableName}" has an invalid end time: "${String(fb.endTime)}".`);
    }

    if (isValidTime(fb.startTime) && isValidTime(fb.endTime)) {
      const startMins = timeToMinutes(fb.startTime as string);
      const endMins = timeToMinutes(fb.endTime as string);
      if (startMins >= endMins) {
        errors.push(`Fixed block "${fb.title || fb.id}" in timetable "${timetableName}" has startTime >= endTime (${fb.startTime} -> ${fb.endTime}).`);
      }
      blocksWithTime.push(fb);
    }

    if (fb.repeatDays !== undefined && fb.repeatDays !== null) {
      if (!Array.isArray(fb.repeatDays) || fb.repeatDays.some((d) => typeof d !== 'number' || d < 0 || d > 6)) {
        errors.push(`Fixed block "${fb.title || fb.id}" in timetable "${timetableName}" has invalid repeatDays.`);
      }
    }
  }

  const timeline = normalizeTimeline(blocksWithTime);
  const overlapErrs = detectOverlap(timeline, `${timetableName} (Fixed Blocks)`);
  errors.push(...overlapErrs);

  return errors;
}

/**
 * Validates structural and logical integrity of a single timetable object.
 */
export function validateTimetable(t: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!isSafeObject(t)) {
    errors.push('Timetable is not a valid object.');
    return { valid: false, errors };
  }

  if (typeof t.id !== 'string' || !t.id.trim()) {
    errors.push('Timetable is missing a unique identifier.');
  }

  const timetableName = typeof t.name === 'string' && t.name.trim() ? t.name : ((t.id as string) || 'unknown');

  if (typeof t.name !== 'string' || !t.name.trim()) {
    errors.push(`Timetable "${timetableName}" is missing a valid name.`);
  }

  // Settings validation
  if (!isSafeObject(t.settings)) {
    errors.push(`Timetable "${timetableName}" is missing settings.`);
  } else {
    const s = t.settings;
    if (!isValidTime(s.wakeTime)) {
      errors.push(`Timetable "${timetableName}" has an invalid wakeTime: "${String(s.wakeTime)}".`);
    }
    if (!isValidTime(s.sleepTime)) {
      errors.push(`Timetable "${timetableName}" has an invalid sleepTime: "${String(s.sleepTime)}".`);
    }
    if (!isValidTheme(s.theme)) {
      errors.push(`Timetable "${timetableName}" has an unsupported theme: "${String(s.theme)}".`);
    }
    if (!isValidTimezone(s.timezone)) {
      errors.push(`Timetable "${timetableName}" has an invalid timezone: "${String(s.timezone)}".`);
    }
  }

  // Validate sessions, todayItems, and fixedBlocks
  errors.push(...validateOriginalSessions(t.originalSessions, timetableName));
  errors.push(...validateTodayItems(t.todayItems, timetableName));
  errors.push(...validateFixedBlocks(t.fixedBlocks, timetableName));

  if (t.todayDate !== null && typeof t.todayDate !== 'string') {
    errors.push(`Timetable "${timetableName}" has an invalid todayDate configuration.`);
  }

  if (typeof t.updatedAt !== 'string' || !t.updatedAt) {
    errors.push(`Timetable "${timetableName}" is missing a last updated timestamp.`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Validates the entire parsed snapshot structure.
 */
export function validateSnapshot(parsed: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!isSafeObject(parsed)) {
    errors.push('Snapshot is not a valid JSON object.');
    return { valid: false, errors };
  }

  if (typeof parsed.activeTimetableId !== 'string' || !parsed.activeTimetableId.trim()) {
    errors.push('Workspace is missing an active timetable identifier.');
  }

  if (!Array.isArray(parsed.timetables) || parsed.timetables.length === 0) {
    errors.push('Workspace must contain at least one timetable.');
  } else {
    const timetableIds = new Set<string>();
    let activeCount = 0;

    for (let tIdx = 0; tIdx < parsed.timetables.length; tIdx++) {
      const t = parsed.timetables[tIdx];
      const tRes = validateTimetable(t);
      if (!tRes.valid) {
        errors.push(...tRes.errors);
      }

      if (isSafeObject(t)) {
        if (typeof t.id === 'string') {
          if (timetableIds.has(t.id)) {
            errors.push(`Duplicate timetable ID detected: "${t.id}".`);
          }
          timetableIds.add(t.id);
        }
        if (t.isActive === true) {
          activeCount++;
        }
      }
    }

    if (activeCount > 1) {
      errors.push('Multiple active timetables detected. Exactly one timetable must be active.');
    }

    if (typeof parsed.activeTimetableId === 'string' && parsed.activeTimetableId.trim()) {
      if (!timetableIds.has(parsed.activeTimetableId)) {
        errors.push(`Active timetable identifier "${parsed.activeTimetableId}" does not exist in the loaded timetables list.`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
