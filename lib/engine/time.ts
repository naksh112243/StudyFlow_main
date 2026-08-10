import { ScheduleItem, EngineSession } from './types';

export function timeToMinutes(time: string): number {
  if (!time) return 0;
  const [hours, minutes] = time.split(':').map(Number);
  return (hours * 60) + minutes;
}

export function minutesToTime(totalMinutes: number): string {
  const positiveMinutes = ((totalMinutes % 1440) + 1440) % 1440;
  const hours = Math.floor(positiveMinutes / 60);
  const minutes = Math.floor(positiveMinutes % 60);
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

export function addMinutes(time: string, mins: number): string {
  return minutesToTime(timeToMinutes(time) + mins);
}

export function getDuration(startTime: string, endTime: string): number {
  let diff = timeToMinutes(endTime) - timeToMinutes(startTime);
  if (diff < 0) diff += 1440;
  return diff;
}

export interface NormalizedTimelineItem {
  id: string;
  subjectId: string | null;
  isBreak: boolean;
  isFreeTime: boolean;
  startMinutes: number;
  endMinutes: number;
  durationMinutes: number;
  status?: string;
  original: ScheduleItem | EngineSession | Record<string, unknown>;
}

/**
 * Normalizes a list of schedule items into a chronological timeline with absolute minutes.
 * Correctly detects and offsets midnight crossings continuously.
 */
export function normalizeTimeline(items: (ScheduleItem | EngineSession | Record<string, unknown>)[]): NormalizedTimelineItem[] {
  const result: NormalizedTimelineItem[] = [];
  if (!items || items.length === 0) return result;

  let currentDayOffset = 0;
  let previousStartRaw = -1;

  for (let i = 0; i < items.length; i++) {
    const item = items[i] as any;
    if (!item || !item.startTime) continue;

    const rawStart = timeToMinutes(String(item.startTime));
    const duration = typeof item.durationMinutes === 'number' ? item.durationMinutes : 0;
    
    // Check if we need to compute endTime
    const endTimeStr = (typeof item.endTime === 'string' ? item.endTime : null) || addMinutes(String(item.startTime), duration);
    const rawEnd = timeToMinutes(endTimeStr);

    if (previousStartRaw !== -1 && rawStart < previousStartRaw) {
      currentDayOffset += 1440;
    }

    const startMinutes = rawStart + currentDayOffset;
    let endMinutes = rawEnd + currentDayOffset;

    if (endMinutes < startMinutes) {
      // Single session crosses midnight
      endMinutes += 1440;
    }

    result.push({
      id: String(item.id || ''),
      subjectId: typeof item.subjectId === 'string' ? item.subjectId : null,
      isBreak: !!item.isBreak,
      isFreeTime: !!item.isFreeTime,
      startMinutes,
      endMinutes,
      durationMinutes: endMinutes - startMinutes,
      status: typeof item.status === 'string' ? item.status : undefined,
      original: item as any,
    });

    previousStartRaw = rawStart;
  }

  return result;
}

/**
 * Checks for overlaps in a normalized timeline.
 * Returns an array of error messages with high detail if any overlap occurs.
 */
export function detectOverlap(timeline: NormalizedTimelineItem[], timetableName = 'default'): string[] {
  const errors: string[] = [];
  const sorted = [...timeline].sort((a, b) => a.startMinutes - b.startMinutes);

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];

    if (curr.startMinutes < prev.endMinutes) {
      const prevName = prev.isBreak ? 'Break' : prev.isFreeTime ? 'Free Time' : (prev.subjectId || prev.id || `Session at index ${i - 1}`);
      const currName = curr.isBreak ? 'Break' : curr.isFreeTime ? 'Free Time' : (curr.subjectId || curr.id || `Session at index ${i}`);
      
      const prevStartStr = minutesToTime(prev.startMinutes);
      const prevEndStr = minutesToTime(prev.endMinutes);
      const currStartStr = minutesToTime(curr.startMinutes);
      const currEndStr = minutesToTime(curr.endMinutes);

      errors.push(
        `Session "${currName}" (${currStartStr} → ${currEndStr}) overlaps with previous session "${prevName}" (${prevStartStr} → ${prevEndStr}) in timetable "${timetableName}" after midnight normalization.`
      );
    }
  }

  return errors;
}
