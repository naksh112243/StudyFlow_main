import { EngineSession, GenerateOptions, ScheduleItem } from './types';
import { recurrenceEngine } from './recurrence';

export function generateTodaySchedule(
  originalSessions: EngineSession[],
  options: GenerateOptions,
  dateStr?: string,
  timezone?: string
): ScheduleItem[] {
  const d = new Date();
  const localDateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const targetDate = dateStr || localDateStr;
  const targetTimezone = timezone || 'UTC';
  return recurrenceEngine.generateOccurrences(originalSessions, targetDate, options, targetTimezone);
}
