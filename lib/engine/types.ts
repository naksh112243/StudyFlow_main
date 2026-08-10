import { RecurrenceRule, ScheduleException } from './recurrence';
import { CognitiveLoadLevel } from './constants';

export type SessionStatus = 'planned' | 'completed' | 'skipped';

export type TimelineBlockType =
  | 'study'
  | 'fixed'
  | 'break'
  | 'exam'
  | 'meeting'
  | 'travel'
  | 'custom';

export interface BaseTimelineBlock {
  id: string;
  title: string;
  type: TimelineBlockType;
  startTime: string | null; // HH:mm format or null if unscheduled
  endTime: string | null;   // HH:mm format or null if unscheduled
  durationMinutes: number;
  repeatDays?: number[];
  color?: string;
  icon?: string;
  metadata?: Record<string, unknown>;
}

export interface StudySessionBlock extends BaseTimelineBlock {
  type: 'study';
  subjectId: string | null;
  status: SessionStatus;
  canAdjust?: boolean; // default true. If false, session is locked and immovable
  priority?: number; // 1 (highest) to 3 (lowest) - defaulting to 2 if not present
  priorityWeight?: number; // 100 (highest) to 25 (low) - defaulting to 50 if not present
  cognitiveLoad?: CognitiveLoadLevel; // 'heavy', 'medium', 'light'
  isDeepWork?: boolean;
  isPinned?: boolean;
  timetableId?: string | null;
  todayScheduleId?: string | null;
  recurrenceRule?: RecurrenceRule;
  exceptions?: ScheduleException[];
  minimumDailyMinutes?: number;
  maximumDailyMinutes?: number;
  // Optional backward-compat flags
  isBreak?: false;
  isFixedBlock?: false;
}

export interface FixedBlock extends BaseTimelineBlock {
  type: 'fixed';
  isLocked: true;
  category?: 'Lunch' | 'Dinner' | 'Gym' | 'College' | 'Prayer' | 'Travel' | 'Custom' | string;
  isFixedBlock?: true;
}

export interface BreakBlock extends BaseTimelineBlock {
  type: 'break';
  isBreak: true;
}

export interface ExamBlock extends BaseTimelineBlock {
  type: 'exam';
  subjectId?: string | null;
  isLocked?: boolean;
}

export interface MeetingBlock extends BaseTimelineBlock {
  type: 'meeting';
  location?: string;
  attendees?: string[];
}

export interface TravelBlock extends BaseTimelineBlock {
  type: 'travel';
  origin?: string;
  destination?: string;
}

export interface CustomBlock extends BaseTimelineBlock {
  type: 'custom';
  customType?: string;
}

export type TimelineBlock =
  | StudySessionBlock
  | FixedBlock
  | BreakBlock
  | ExamBlock
  | MeetingBlock
  | TravelBlock
  | CustomBlock;

export interface FreeTimeBlock {
  id: string;
  type?: 'custom' | string;
  isFreeTime: true;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

// Backward-compatibility aliases and types
export type FixedBlockItem = FixedBlock;
export type EngineSession = StudySessionBlock;

export type ScheduleItem = TimelineBlock | FreeTimeBlock;

export function assertExhaustive(x: never): never {
  throw new Error(`Unexpected TimelineBlock type: ${JSON.stringify(x)}`);
}

/**
 * Type Guards for TimelineBlock variants and ScheduleItems
 */
export function isFreeTimeBlock(item: unknown): item is FreeTimeBlock {
  return typeof item === 'object' && item !== null && 'isFreeTime' in item && (item as FreeTimeBlock).isFreeTime === true;
}

export function isStudyBlock(item: unknown): item is StudySessionBlock {
  if (typeof item !== 'object' || item === null || isFreeTimeBlock(item)) return false;
  const block = item as Record<string, unknown>;
  if (block.type === 'study') return true;
  if (!block.type && !block.isFixedBlock && !block.isBreak && !block.isLocked && !block.category) return true;
  return false;
}

export function isFixedBlock(item: unknown): item is FixedBlock {
  if (typeof item !== 'object' || item === null || isFreeTimeBlock(item)) return false;
  const block = item as Record<string, unknown>;
  if (block.type === 'fixed') return true;
  if (!block.type && (Boolean(block.isFixedBlock) || Boolean(block.isLocked) || Boolean(block.category))) return true;
  return false;
}

export function isBreakBlock(item: unknown): item is BreakBlock {
  if (typeof item !== 'object' || item === null || isFreeTimeBlock(item)) return false;
  const block = item as Record<string, unknown>;
  if (block.type === 'break') return true;
  if (!block.type && Boolean(block.isBreak)) return true;
  return false;
}

export function isExamBlock(item: unknown): item is ExamBlock {
  if (typeof item !== 'object' || item === null || isFreeTimeBlock(item)) return false;
  return (item as Record<string, unknown>).type === 'exam';
}

export function isMeetingBlock(item: unknown): item is MeetingBlock {
  if (typeof item !== 'object' || item === null || isFreeTimeBlock(item)) return false;
  return (item as Record<string, unknown>).type === 'meeting';
}

export function isTravelBlock(item: unknown): item is TravelBlock {
  if (typeof item !== 'object' || item === null || isFreeTimeBlock(item)) return false;
  return (item as Record<string, unknown>).type === 'travel';
}

export function isCustomBlock(item: unknown): item is CustomBlock {
  if (typeof item !== 'object' || item === null || isFreeTimeBlock(item)) return false;
  return (item as Record<string, unknown>).type === 'custom';
}

export function isTimelineBlock(item: unknown): item is TimelineBlock {
  if (typeof item !== 'object' || item === null || isFreeTimeBlock(item)) return false;
  const block = item as Record<string, unknown>;
  return typeof block.type === 'string' && ['study', 'fixed', 'break', 'exam', 'meeting', 'travel', 'custom'].includes(block.type);
}

/**
 * Normalizes any schedule item into a strongly typed TimelineBlock.
 * Performs fast pass-through if the item is already a valid TimelineBlock.
 */
export function normalizeToTimelineBlock(item: unknown): TimelineBlock {
  if (!item || typeof item !== 'object') {
    return {
      id: crypto.randomUUID(),
      title: 'Unknown Block',
      type: 'custom',
      startTime: null,
      endTime: null,
      durationMinutes: 0,
    };
  }

  const obj = item as Record<string, unknown>;

  // Fast pass-through if already typed TimelineBlock with a known type
  if (
    typeof obj.type === 'string' &&
    ['study', 'fixed', 'break', 'exam', 'meeting', 'travel', 'custom'].includes(obj.type)
  ) {
    return obj as unknown as TimelineBlock;
  }

  // Legacy format detection
  if (obj.isFixedBlock || obj.isFixed || obj.isLocked || obj.category) {
    return {
      id: String(obj.id || crypto.randomUUID()),
      title: String(obj.title || obj.category || 'Fixed Block'),
      type: 'fixed',
      startTime: (obj.startTime as string) || null,
      endTime: (obj.endTime as string) || null,
      durationMinutes: typeof obj.durationMinutes === 'number' ? obj.durationMinutes : 0,
      repeatDays: Array.isArray(obj.repeatDays) ? (obj.repeatDays as number[]) : undefined,
      color: obj.color as string | undefined,
      icon: obj.icon as string | undefined,
      isLocked: true,
      category: (obj.category as string) || 'Custom',
      isFixedBlock: true,
    };
  }

  if (obj.isBreak) {
    return {
      id: String(obj.id || crypto.randomUUID()),
      title: String(obj.title || 'Break'),
      type: 'break',
      startTime: (obj.startTime as string) || null,
      endTime: (obj.endTime as string) || null,
      durationMinutes: typeof obj.durationMinutes === 'number' ? obj.durationMinutes : 0,
      isBreak: true,
    };
  }

  // Default to study session
  return {
    id: String(obj.id || crypto.randomUUID()),
    title: String(obj.title || obj.subjectId || 'Study Session'),
    type: 'study',
    subjectId: (obj.subjectId as string) || null,
    startTime: (obj.startTime as string) || null,
    endTime: (obj.endTime as string) || null,
    durationMinutes: typeof obj.durationMinutes === 'number' ? obj.durationMinutes : 0,
    status: (obj.status as SessionStatus) || 'planned',
    canAdjust: obj.canAdjust !== false,
    priority: typeof obj.priority === 'number' ? obj.priority : undefined,
    priorityWeight: typeof obj.priorityWeight === 'number' ? obj.priorityWeight : undefined,
    cognitiveLoad: obj.cognitiveLoad as CognitiveLoadLevel | undefined,
    isDeepWork: Boolean(obj.isDeepWork),
    isPinned: Boolean(obj.isPinned),
    timetableId: (obj.timetableId as string) || null,
    todayScheduleId: (obj.todayScheduleId as string) || null,
    recurrenceRule: obj.recurrenceRule as RecurrenceRule | undefined,
    exceptions: obj.exceptions as ScheduleException[] | undefined,
    minimumDailyMinutes: typeof obj.minimumDailyMinutes === 'number' ? obj.minimumDailyMinutes : undefined,
    maximumDailyMinutes: typeof obj.maximumDailyMinutes === 'number' ? obj.maximumDailyMinutes : undefined,
    repeatDays: Array.isArray(obj.repeatDays) ? (obj.repeatDays as number[]) : undefined,
    color: obj.color as string | undefined,
    icon: obj.icon as string | undefined,
  };
}

export interface EngineState {
  todayScheduleId: string | null;
  date: string | null;
  items: ScheduleItem[];
  isDayCompleted: boolean;
}

export interface ProgressState {
  totalPlannedMinutes: number;
  completedMinutes: number;
  skippedMinutes: number;
  percentage: number;
}

export interface GenerateOptions {
  wakeUpTime: string; // HH:mm
  bedTime?: string; // HH:mm
  sleepTime?: string; // HH:mm alias
  deepWorkMinDuration?: number; // minutes
  breakInterval?: number; // minutes
  breakDuration?: number; // minutes
  fixedBlocks?: FixedBlock[];
}

export interface AdjustOptions {
  currentTime: string; // HH:mm
  preserveOrder?: boolean;
}
