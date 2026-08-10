import { ScheduleItem, EngineSession, GenerateOptions, FreeTimeBlock } from './types';
import { addMinutes, timeToMinutes } from './time';

export function completeSession(
  items: ScheduleItem[],
  sessionId: string,
  currentTime: string,
  options: GenerateOptions & { bedTime?: string }
): ScheduleItem[] {
  // Mark the session as completed
  const newItems = items.map(item => {
    if ('status' in item && item.id === sessionId) {
      return { ...item, status: 'completed' as const };
    }
    return item;
  });

  // Calculate free time if they finished earlier than expected
  const completedItem = items.find(i => i.id === sessionId) as EngineSession;
  
  if (completedItem && completedItem.endTime) {
    const expectedEnd = timeToMinutes(completedItem.endTime);
    const actualEnd = timeToMinutes(currentTime);
    
    if (actualEnd < expectedEnd) {
      // Finished early, generate free time
      const freeTimeDuration = expectedEnd - actualEnd;
      const index = newItems.findIndex(i => i.id === sessionId);
      newItems.splice(index + 1, 0, {
        id: crypto.randomUUID(),
        isFreeTime: true,
        startTime: currentTime,
        endTime: completedItem.endTime,
        durationMinutes: freeTimeDuration
      } as FreeTimeBlock);
    }
  }

  // We DO NOT automatically adjust the schedule for the rest of the day.
  return newItems;
}

export function skipSession(
  items: ScheduleItem[],
  sessionId: string,
  currentTime: string,
  options: GenerateOptions & { bedTime?: string }
): ScheduleItem[] {
  // Skip the session
  const newItems = items.map(item => {
    if ('status' in item && item.id === sessionId) {
      return { ...item, status: 'skipped' as const };
    }
    return item;
  });

  // We DO NOT automatically adjust the schedule.
  return newItems;
}

