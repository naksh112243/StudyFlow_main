import { ScheduleItem, EngineSession, AdjustOptions, GenerateOptions } from './types';
import { MIN_SESSION_DURATION } from './constants';
import { timeToMinutes, minutesToTime, addMinutes } from './time';
import { isFixedBlock } from './types';

function isFixed(item: ScheduleItem): boolean {
  if (isFixedBlock(item)) return true;
  if ('isLocked' in item && item.isLocked === true) return true;
  if ('canAdjust' in item && item.canAdjust === false) return true;
  return false;
}

function markAsCarryForward(item: ScheduleItem): ScheduleItem {
  if ('status' in item) {
    return {
      ...item,
      status: 'skipped',
      subjectId: item.subjectId?.endsWith(' (Carry Forward)') ? item.subjectId : `${item.subjectId} (Carry Forward)`,
      startTime: null,
      endTime: null,
    } as ScheduleItem;
  }
  return {
    ...item,
    startTime: null,
    endTime: null,
  } as ScheduleItem;
}

export function adjustTodaySchedule(
  items: ScheduleItem[],
  adjustOptions: AdjustOptions,
  generateOptions: GenerateOptions & { bedTime?: string }
): ScheduleItem[] {
  const pastItems = items.filter(item => 'status' in item && (item.status === 'completed' || item.status === 'skipped'));
  const remainingItems = items.filter(item => !pastItems.includes(item));
  
  const bedTimeMins = timeToMinutes(generateOptions.bedTime || '23:59');
  let cursor = timeToMinutes(adjustOptions.currentTime);

  const fixedItems = remainingItems.filter(isFixed);
  const movableItems = remainingItems.filter(i => !isFixed(i));

  // Sort movable items by their original start time to preserve relative order
  movableItems.sort((a, b) => timeToMinutes(a.startTime || '23:59') - timeToMinutes(b.startTime || '23:59'));

  const result: ScheduleItem[] = [...pastItems];

  for (const m of movableItems) {
    const dur = m.durationMinutes || 0;
    if (dur <= 0) continue;

    // Advance cursor if it overlaps with any fixed item
    while (true) {
      const overlappingFixed = fixedItems.find(f => {
        const fStart = timeToMinutes(f.startTime || '00:00');
        const fEnd = timeToMinutes(f.endTime || '23:59');
        return cursor < fEnd && cursor + dur > fStart;
      });

      if (overlappingFixed) {
        cursor = timeToMinutes(overlappingFixed.endTime || '23:59');
      } else {
        break;
      }
    }

    if (cursor >= bedTimeMins) {
      result.push(markAsCarryForward(m));
      continue;
    }

    if (cursor + dur > bedTimeMins) {
      const available = bedTimeMins - cursor;
      if (available >= MIN_SESSION_DURATION) {
        result.push({
          ...m,
          startTime: minutesToTime(cursor),
          endTime: minutesToTime(cursor + available),
          durationMinutes: available
        } as ScheduleItem);
        cursor += available;
        
        // Mark remainder as carry forward
        const remainder = { ...m, durationMinutes: dur - available } as ScheduleItem;
        result.push(markAsCarryForward(remainder));
      } else {
        result.push(markAsCarryForward(m));
      }
      continue;
    }

    result.push({
      ...m,
      startTime: minutesToTime(cursor),
      endTime: minutesToTime(cursor + dur),
      durationMinutes: dur
    } as ScheduleItem);
    cursor += dur;
  }

  result.push(...fixedItems);

  // Sort chronologically, putting null start times (carry forward) at the end
  result.sort((a, b) => {
    if (!a.startTime && !b.startTime) return 0;
    if (!a.startTime) return 1;
    if (!b.startTime) return -1;
    return timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
  });

  return result;
}
