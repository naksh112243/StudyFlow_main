import { ScheduleItem, EngineSession, AdjustOptions, GenerateOptions } from './types';
import { DEFAULT_DEEP_WORK_MIN_DURATION, MIN_SESSION_DURATION } from './constants';
import { ReplanningPolicy } from './policies';
import { insertBreaks } from './breaks';
import { enforceBedTimeInvariant } from './validation';

export function adjustTodaySchedule(
  items: ScheduleItem[],
  adjustOptions: AdjustOptions,
  generateOptions: GenerateOptions & { bedTime?: string }
): ScheduleItem[] {
  // Filter out completed and skipped sessions as immutable past events
  const pastItems = items.filter(item => 'status' in item && (item.status === 'completed' || item.status === 'skipped'));
  const remainingSessions = items.filter(item => 'status' in item && item.status === 'planned') as EngineSession[];
  
  if (remainingSessions.length === 0) {
    return items; // Nothing to adjust
  }

  const bedTime = generateOptions.bedTime || '23:59';
  const deepWorkMin = generateOptions.deepWorkMinDuration ?? DEFAULT_DEEP_WORK_MIN_DURATION;

  // Utilize our advanced, modular ReplanningPolicy to handle Shifting, Compressing, Splitting, and Carry Forwards
  const replannedItems = ReplanningPolicy.replanRemainingSessions(
    remainingSessions,
    adjustOptions.currentTime,
    bedTime,
    deepWorkMin,
    MIN_SESSION_DURATION
  );

  // Separate active/planned items from carried-forward items
  const plannedSessions = replannedItems.filter(item => 'status' in item && item.status === 'planned') as EngineSession[];
  const carriedForwardItems = replannedItems.filter(item => !('status' in item) || item.status !== 'planned');

  // Insert adaptive, intelligence-driven breaks into the remaining planned schedule
  const plannedWithBreaks = insertBreaks(plannedSessions, {
    ...generateOptions,
    wakeUpTime: adjustOptions.currentTime
  });

  const combined = [...pastItems, ...plannedWithBreaks, ...carriedForwardItems];
  return enforceBedTimeInvariant(combined, bedTime);
}

