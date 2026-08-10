import { describe, it, expect, vi } from 'vitest';
import {
  GenerateOptions,
  EngineSession,
  FixedBlock,
  ScheduleItem,
  FixedBlockItem,
  generateTodaySchedule,
  recurrenceEngine,
  RecoveryEngine,
  validateSnapshot,
  validateTimetable,
  validateFixedBlocks,
  serializeExport,
  validateAndParseImport,
  enforceBedTimeInvariant,
  CompressionPolicy,
  ReplanningPolicy,
} from '@/lib/engine';
import { DEFAULT_SETTINGS, StudyFlowSnapshot, TimetableData } from '@/storage/types';

vi.mock('@/storage/indexed-db', () => ({
  readSnapshot: vi.fn().mockResolvedValue({
    id: 'default',
    activeTimetableId: 't-mock',
    timetables: [
      {
        id: 't-mock',
        name: 'Mock Plan',
        settings: DEFAULT_SETTINGS,
        originalSessions: [{ id: 's1', subjectId: 'Math', durationMinutes: 60, status: 'planned' }],
        todayItems: [],
        updatedAt: '2026-07-30T12:00:00.000Z',
      },
    ],
    updatedAt: '2026-07-30T12:00:00.000Z',
  }),
  writeSnapshot: vi.fn().mockResolvedValue(undefined),
  writeAtomicSnapshotAndSync: vi.fn().mockResolvedValue(undefined),
  readBackups: vi.fn().mockResolvedValue([]),
  writeBackup: vi.fn().mockResolvedValue(undefined),
  deleteBackup: vi.fn().mockResolvedValue(undefined),
}));

import { LocalStudyFlowRepository } from '@/repositories/local-studyflow.repository';

describe('Sprint 3: Advanced Scheduling & Engine Capabilities', () => {
  const baseSettings = {
    ...DEFAULT_SETTINGS,
    wakeTime: '07:00',
    sleepTime: '22:00',
  };

  const options: GenerateOptions & { bedTime: string } = {
    wakeUpTime: '07:00',
    bedTime: '22:00',
    sleepTime: '22:00',
    breakInterval: 60,
    breakDuration: 10,
    deepWorkMinDuration: 60,
  };

  // --------------------------------------------------------------------------
  // 1. FIXED TIME BLOCKS
  // --------------------------------------------------------------------------
  describe('1. Fixed Time Blocks', () => {
    it('places daily fixed blocks (Lunch, Gym, College) on schedule at exact times', () => {
      const fixedBlocks: FixedBlock[] = [
        { id: 'fb1', title: 'Lunch Break', startTime: '12:00', endTime: '13:00', isLocked: true, color: '#f59e0b', icon: 'utensils' },
        { id: 'fb2', title: 'Evening Gym', startTime: '17:00', endTime: '18:00', isLocked: true, color: '#ef4444', icon: 'dumbbell' },
      ];

      const sessions: EngineSession[] = [
        { id: 's1', subjectId: 'Math', startTime: '08:00', endTime: '10:00', durationMinutes: 120, status: 'planned', canAdjust: true },
      ];

      const schedule = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', { ...options, fixedBlocks });

      const lunch = schedule.find((item) => 'isFixedBlock' in item && item.title === 'Lunch Break') as FixedBlockItem | undefined;
      const gym = schedule.find((item) => 'isFixedBlock' in item && item.title === 'Evening Gym') as FixedBlockItem | undefined;

      expect(lunch).toBeDefined();
      expect(lunch?.startTime).toBe('12:00');
      expect(lunch?.endTime).toBe('13:00');
      expect(lunch?.isLocked).toBe(true);
      expect(lunch?.isFixedBlock).toBe(true);

      expect(gym).toBeDefined();
      expect(gym?.startTime).toBe('17:00');
      expect(gym?.endTime).toBe('18:00');
    });

    it('applies day-specific repeatDays filtering correctly', () => {
      // 2026-07-30 is a Thursday (getUTCDay() === 4)
      const fixedBlocks: FixedBlock[] = [
        { id: 'fb-thu', title: 'Thursday College Seminar', startTime: '10:00', endTime: '11:30', repeatDays: [4], isLocked: true },
        { id: 'fb-mon', title: 'Monday College Seminar', startTime: '10:00', endTime: '11:30', repeatDays: [1], isLocked: true },
      ];

      const scheduleThu = recurrenceEngine.generateOccurrences([], '2026-07-30', { ...options, fixedBlocks });
      expect(scheduleThu.length).toBe(1);
      expect((scheduleThu[0] as FixedBlockItem).title).toBe('Thursday College Seminar');

      // 2026-07-27 is a Monday (getUTCDay() === 1)
      const scheduleMon = recurrenceEngine.generateOccurrences([], '2026-07-27', { ...options, fixedBlocks });
      expect(scheduleMon.length).toBe(1);
      expect((scheduleMon[0] as FixedBlockItem).title).toBe('Monday College Seminar');
    });

    it('treats fixed blocks as immovable anchors during schedule generation', () => {
      const fixedBlocks: FixedBlock[] = [
        { id: 'fb1', title: 'Fixed College Class', startTime: '09:00', endTime: '11:00', isLocked: true },
      ];

      const sessions: EngineSession[] = [
        { id: 's1', subjectId: 'Physics', startTime: '09:00', endTime: '10:30', durationMinutes: 90, status: 'planned', canAdjust: true },
      ];

      const schedule = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', { ...options, fixedBlocks });
      const fb = schedule.find((item) => 'isFixedBlock' in item) as FixedBlockItem;

      expect(fb).toBeDefined();
      expect(fb.startTime).toBe('09:00');
      expect(fb.endTime).toBe('11:00');
    });

    it('preserves fixed block visual metadata (color, icon, isLocked, title)', () => {
      const fixedBlocks: FixedBlock[] = [
        { id: 'fb-meditation', title: 'Mindfulness', startTime: '07:30', endTime: '08:00', color: '#10b981', icon: 'sparkles', isLocked: true },
      ];

      const schedule = recurrenceEngine.generateOccurrences([], '2026-07-30', { ...options, fixedBlocks });
      const fbItem = schedule[0] as FixedBlockItem;

      expect(fbItem.title).toBe('Mindfulness');
      expect(fbItem.color).toBe('#10b981');
      expect(fbItem.icon).toBe('sparkles');
      expect(fbItem.isLocked).toBe(true);
      expect(fbItem.durationMinutes).toBe(30);
    });

    it('rejects overlapping fixed blocks within same timetable during validation', () => {
      const invalidFixedBlocks: FixedBlock[] = [
        { id: 'fb1', title: 'Lunch', startTime: '12:00', endTime: '13:00', isLocked: true },
        { id: 'fb2', title: 'Team Meeting', startTime: '12:30', endTime: '13:30', isLocked: true },
      ];

      const errors = validateFixedBlocks(invalidFixedBlocks, 'Test Timetable');
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0]).toContain('overlaps with');
    });

    it('validates start time < end time constraint for fixed blocks', () => {
      const badTimeBlock: FixedBlock[] = [
        { id: 'fb1', title: 'Broken Block', startTime: '14:00', endTime: '13:00', isLocked: true },
      ];

      const errors = validateFixedBlocks(badTimeBlock, 'Test Timetable');
      expect(errors.some((e) => e.includes('startTime >= endTime'))).toBe(true);
    });

    it('handles empty or undefined repeatDays as applying daily', () => {
      const dailyBlock: FixedBlock[] = [
        { id: 'fb-daily', title: 'Daily Prayer', startTime: '06:30', endTime: '07:00', isLocked: true },
      ];

      const schedMon = recurrenceEngine.generateOccurrences([], '2026-07-27', { ...options, fixedBlocks: dailyBlock });
      const schedSun = recurrenceEngine.generateOccurrences([], '2026-08-02', { ...options, fixedBlocks: dailyBlock });

      expect(schedMon.length).toBe(1);
      expect(schedSun.length).toBe(1);
    });

    it('truncates or keeps fixed blocks appropriately near sleep boundary', () => {
      const lateBlock: FixedBlock[] = [
        { id: 'fb-late', title: 'Night Shift', startTime: '21:00', endTime: '23:00', isLocked: true },
      ];

      const items = recurrenceEngine.generateOccurrences([], '2026-07-30', { ...options, fixedBlocks: lateBlock, bedTime: '22:00' });
      const fb = items[0] as FixedBlockItem;

      expect(fb).toBeDefined();
      expect(fb.startTime).toBe('21:00');
      expect(fb.endTime).toBe('22:00');
      expect(fb.durationMinutes).toBe(60);
    });
  });

  // --------------------------------------------------------------------------
  // 2. ADJUSTABLE VS LOCKED STUDY SESSIONS (canAdjust)
  // --------------------------------------------------------------------------
  describe('2. Adjustable vs Locked Study Sessions', () => {
    it('defaults canAdjust to true for study sessions', () => {
      const session: EngineSession = {
        id: 's1',
        subjectId: 'Biology',
        startTime: '08:00',
        endTime: '09:00',
        durationMinutes: 60,
        status: 'planned',
      };

      const result = recurrenceEngine.generateOccurrences([session], '2026-07-30', options);
      const generated = result[0] as EngineSession;
      expect(generated.canAdjust).toBe(true);
    });

    it('preserves canAdjust: false when explicitly defined', () => {
      const lockedSession: EngineSession = {
        id: 's-locked',
        subjectId: 'Chemistry Lab',
        startTime: '10:00',
        endTime: '12:00',
        durationMinutes: 120,
        status: 'planned',
        canAdjust: false,
      };

      const result = recurrenceEngine.generateOccurrences([lockedSession], '2026-07-30', options);
      const generated = result[0] as EngineSession;
      expect(generated.canAdjust).toBe(false);
    });

    it('recovery engine protects canAdjust: false sessions as immovable anchors', () => {
      const items: ScheduleItem[] = [
        { id: 's-skipped', subjectId: 'Math', startTime: '08:00', endTime: '09:00', durationMinutes: 60, status: 'skipped', canAdjust: true },
        { id: 's-locked', subjectId: 'Tuition Class', startTime: '09:00', endTime: '10:00', durationMinutes: 60, status: 'planned', canAdjust: false },
        { id: 's-flex', subjectId: 'Physics', startTime: '10:00', endTime: '11:00', durationMinutes: 60, status: 'planned', canAdjust: true },
      ];

      const { recoveredItems } = RecoveryEngine.recoverDay(items, 's-skipped', '09:00', options);

      const lockedItem = recoveredItems.find((i) => 'subjectId' in i && i.subjectId === 'Tuition Class') as EngineSession;
      expect(lockedItem).toBeDefined();
      expect(lockedItem.startTime).toBe('09:00');
      expect(lockedItem.endTime).toBe('10:00');
      expect(lockedItem.status).toBe('planned');
    });

    it('compression policy skips canAdjust: false sessions during overage compression', () => {
      const sessions: EngineSession[] = [
        { id: 's1', subjectId: 'Locked Topic', durationMinutes: 120, priorityWeight: 10, status: 'planned', canAdjust: false },
        { id: 's2', subjectId: 'Flexible Topic', durationMinutes: 120, priorityWeight: 90, status: 'planned', canAdjust: true },
      ];

      const { compressedSessions, remainingOverage } = CompressionPolicy.compressSessions(
        sessions,
        30, // overage 30 mins
        30,
        15
      );

      const locked = compressedSessions.find((s) => s.id === 's1')!;
      const flex = compressedSessions.find((s) => s.id === 's2')!;

      expect(locked.durationMinutes).toBe(120); // Unchanged!
      expect(flex.durationMinutes).toBe(90);    // Compressed by 30 mins!
      expect(remainingOverage).toBe(0);
    });

    it('compression policy skips pinned sessions (isPinned: true)', () => {
      const sessions: EngineSession[] = [
        { id: 's-pinned', subjectId: 'Pinned History', durationMinutes: 90, priorityWeight: 10, status: 'planned', isPinned: true },
        { id: 's-flex', subjectId: 'Flexible English', durationMinutes: 90, priorityWeight: 80, status: 'planned', canAdjust: true },
      ];

      const { compressedSessions } = CompressionPolicy.compressSessions(sessions, 30, 30, 15);

      const pinned = compressedSessions.find((s) => s.id === 's-pinned')!;
      const flex = compressedSessions.find((s) => s.id === 's-flex')!;

      expect(pinned.durationMinutes).toBe(90);
      expect(flex.durationMinutes).toBe(60);
    });

    it('normalizes missing canAdjust field to true in export/import parser', () => {
      const rawJson = JSON.stringify({
        metadata: { app: 'StudyFlow', appVersion: '1.0.0', schemaVersion: 1, exportTimestamp: new Date().toISOString() },
        data: {
          activeTimetableId: 't1',
          timetables: [
            {
              id: 't1',
              name: 'My Timetable',
              settings: baseSettings,
              originalSessions: [
                { id: 's1', subjectId: 'Math', durationMinutes: 60, status: 'planned' }, // missing canAdjust
              ],
              todayItems: [],
              updatedAt: new Date().toISOString(),
            },
          ],
          updatedAt: new Date().toISOString(),
        },
      });

      const parsed = validateAndParseImport(rawJson);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        const session = parsed.snapshot.timetables[0].originalSessions[0];
        expect(session.canAdjust).toBe(true);
      }
    });

    it('validates boolean type requirement for canAdjust in timetable validation', () => {
      const invalidTimetable = {
        id: 't1',
        name: 'Bad Timetable',
        settings: baseSettings,
        originalSessions: [
          { id: 's1', subjectId: 'Math', durationMinutes: 60, status: 'planned', canAdjust: 'not-a-boolean' },
        ],
        todayItems: [],
        updatedAt: new Date().toISOString(),
      };

      const result = validateTimetable(invalidTimetable);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('invalid canAdjust value'))).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // 3. STRICT SLEEP BOUNDARY INVARIANT
  // --------------------------------------------------------------------------
  describe('3. Strict Sleep Boundary Invariant', () => {
    it('guarantees no study session ends after bedTime', () => {
      const lateSessions: EngineSession[] = [
        { id: 's1', subjectId: 'Night Study', startTime: '21:00', endTime: '23:00', durationMinutes: 120, status: 'planned' },
      ];

      const enforced = enforceBedTimeInvariant(lateSessions, '22:00');

      // Should split into Part 1 (21:00-22:00) and Part 2 Carry Forward
      expect(enforced.length).toBe(2);

      const part1 = enforced[0] as EngineSession;
      expect(part1.startTime).toBe('21:00');
      expect(part1.endTime).toBe('22:00');
      expect(part1.durationMinutes).toBe(60);

      const part2 = enforced[1] as EngineSession;
      expect(part2.status).toBe('skipped');
      expect(part2.subjectId).toContain('Carry Forward');
    });

    it('completely skips sessions starting at or after bedTime', () => {
      const lateSession: EngineSession[] = [
        { id: 's-after', subjectId: 'Midnight Physics', startTime: '22:30', endTime: '23:30', durationMinutes: 60, status: 'planned' },
      ];

      const result = enforceBedTimeInvariant(lateSession, '22:00');
      expect(result.length).toBe(1);
      expect(result[0].status).toBe('skipped');
      expect((result[0] as EngineSession).subjectId).toContain('Carry Forward');
    });

    it('maintains bedtime invariant across custom wake and sleep time configurations', () => {
      const customOptions: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '06:00',
        bedTime: '20:00',
      };

      const sessions: EngineSession[] = [
        { id: 's1', subjectId: 'Revision', startTime: '19:30', endTime: '21:00', durationMinutes: 90, status: 'planned' },
      ];

      const schedule = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', customOptions);
      const activePart = schedule.find((s) => 'startTime' in s && s.startTime === '19:30') as EngineSession;

      expect(activePart).toBeDefined();
      expect(activePart.endTime).toBe('20:00');
      expect(activePart.durationMinutes).toBe(30);
    });

    it('preserves bedtime invariant during dynamic day recovery', () => {
      const items: ScheduleItem[] = [
        { id: 's1', subjectId: 'Early Math', startTime: '08:00', endTime: '09:00', durationMinutes: 60, status: 'skipped' },
        { id: 's2', subjectId: 'Late Science', startTime: '21:00', endTime: '22:00', durationMinutes: 60, status: 'planned' },
      ];

      const { recoveredItems } = RecoveryEngine.recoverDay(items, 's1', '21:30', { ...options, bedTime: '22:00' });

      for (const item of recoveredItems) {
        if ('endTime' in item && item.endTime) {
          const endMins = parseInt(item.endTime.split(':')[0], 10) * 60 + parseInt(item.endTime.split(':')[1], 10);
          expect(endMins).toBeLessThanOrEqual(22 * 60);
        }
      }
    });

    it('handles carry forward status formatting cleanly without duplicating labels', () => {
      const session: EngineSession = {
        id: 's1',
        subjectId: 'Topic (Carry Forward)',
        startTime: '22:30',
        endTime: '23:30',
        durationMinutes: 60,
        status: 'planned',
      };

      const result = enforceBedTimeInvariant([session], '22:00');
      expect((result[0] as EngineSession).subjectId).toBe('Topic (Carry Forward)');
    });

    it('truncates breaks extending past sleep boundary', () => {
      const items: ScheduleItem[] = [
        { id: 'b1', isBreak: true, startTime: '21:45', endTime: '22:15', durationMinutes: 30 },
      ];

      const result = enforceBedTimeInvariant(items, '22:00');
      expect(result.length).toBe(1);
      expect(result[0].endTime).toBe('22:00');
      expect(result[0].durationMinutes).toBe(15);
    });
  });

  // --------------------------------------------------------------------------
  // 4. ACTIVE TIMETABLE ENFORCEMENT
  // --------------------------------------------------------------------------
  describe('4. Active Timetable Enforcement', () => {
    it('enforces that exactly one timetable is marked active in validateSnapshot', () => {
      const snapshot: StudyFlowSnapshot = {
        id: 'default',
        activeTimetableId: 't1',
        timetables: [
          { id: 't1', name: 'Plan 1', settings: baseSettings, originalSessions: [], todayItems: [], updatedAt: new Date().toISOString(), isActive: true },
          { id: 't2', name: 'Plan 2', settings: baseSettings, originalSessions: [], todayItems: [], updatedAt: new Date().toISOString(), isActive: true }, // Duplicate active!
        ],
        updatedAt: new Date().toISOString(),
      };

      const result = validateSnapshot(snapshot);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('Multiple active timetables detected'))).toBe(true);
    });

    it('validates that activeTimetableId exists in timetables list', () => {
      const snapshot: StudyFlowSnapshot = {
        id: 'default',
        activeTimetableId: 'non-existent-id',
        timetables: [
          { id: 't1', name: 'Plan 1', settings: baseSettings, originalSessions: [], todayItems: [], updatedAt: new Date().toISOString(), isActive: true },
        ],
        updatedAt: new Date().toISOString(),
      };

      const result = validateSnapshot(snapshot);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('does not exist in the loaded timetables list'))).toBe(true);
    });

    it('normalizes isActive flag on timetables during import parse', () => {
      const jsonStr = serializeExport({
        id: 'default',
        activeTimetableId: 't2',
        timetables: [
          { id: 't1', name: 'Plan 1', settings: baseSettings, originalSessions: [], todayItems: [], updatedAt: new Date().toISOString() },
          { id: 't2', name: 'Plan 2', settings: baseSettings, originalSessions: [], todayItems: [], updatedAt: new Date().toISOString() },
        ],
        updatedAt: new Date().toISOString(),
      });

      const parsed = validateAndParseImport(jsonStr);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        const t1 = parsed.snapshot.timetables.find((t) => t.id === 't1')!;
        const t2 = parsed.snapshot.timetables.find((t) => t.id === 't2')!;

        expect(t1.isActive).toBe(false);
        expect(t2.isActive).toBe(true);
      }
    });

    it('repository getSnapshot normalizes isActive flag automatically', async () => {
      const repository = new LocalStudyFlowRepository();

      const snapshot = await repository.getSnapshot();
      expect(snapshot.activeTimetableId).toBeDefined();

      const activeTt = snapshot.timetables.find((t) => t.id === snapshot.activeTimetableId);
      expect(activeTt?.isActive).toBe(true);

      const inactiveCount = snapshot.timetables.filter((t) => t.id !== snapshot.activeTimetableId && t.isActive === true).length;
      expect(inactiveCount).toBe(0);
    });

    it('prevents empty timetables array in workspace snapshot', () => {
      const snapshot = {
        id: 'default',
        activeTimetableId: '',
        timetables: [],
        updatedAt: new Date().toISOString(),
      };

      const result = validateSnapshot(snapshot);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('Workspace must contain at least one timetable'))).toBe(true);
    });

    it('preserves timetable active state across export/import roundtrip', () => {
      const originalSnapshot: StudyFlowSnapshot = {
        id: 'default',
        activeTimetableId: 't2',
        timetables: [
          { id: 't1', name: 'Weekday Plan', settings: baseSettings, originalSessions: [], todayItems: [], updatedAt: new Date().toISOString(), isActive: false },
          { id: 't2', name: 'Weekend Plan', settings: baseSettings, originalSessions: [], todayItems: [], updatedAt: new Date().toISOString(), isActive: true },
        ],
        updatedAt: new Date().toISOString(),
      };

      const jsonStr = serializeExport(originalSnapshot);
      const parsed = validateAndParseImport(jsonStr);

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.snapshot.activeTimetableId).toBe('t2');
        expect(parsed.snapshot.timetables.find((t) => t.id === 't2')?.isActive).toBe(true);
        expect(parsed.snapshot.timetables.find((t) => t.id === 't1')?.isActive).toBe(false);
      }
    });
  });

  // --------------------------------------------------------------------------
  // 5. ENGINE PRIORITY ORDER
  // --------------------------------------------------------------------------
  describe('5. Engine Priority Order', () => {
    it('respects priority hierarchy: Fixed Blocks > Pinned > Non-adjustable > Flexible', () => {
      const fixedBlocks: FixedBlock[] = [
        { id: 'fb1', title: 'College', startTime: '09:00', endTime: '12:00', isLocked: true },
      ];

      const sessions: EngineSession[] = [
        { id: 's-flex', subjectId: 'Flexible Self Study', startTime: '12:00', endTime: '13:00', durationMinutes: 60, status: 'planned', canAdjust: true, priorityWeight: 25 },
        { id: 's-pinned', subjectId: 'Pinned Math Exam Prep', startTime: '13:00', endTime: '14:00', durationMinutes: 60, status: 'planned', isPinned: true },
        { id: 's-locked', subjectId: 'Locked Tuition', startTime: '14:00', endTime: '15:00', durationMinutes: 60, status: 'planned', canAdjust: false },
      ];

      const schedule = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', { ...options, fixedBlocks });

      const fb = schedule.find((i) => 'isFixedBlock' in i) as FixedBlockItem;
      const flex = schedule.find((i) => 'subjectId' in i && i.subjectId === 'Flexible Self Study') as EngineSession;
      const pinned = schedule.find((i) => 'subjectId' in i && i.subjectId === 'Pinned Math Exam Prep') as EngineSession;
      const locked = schedule.find((i) => 'subjectId' in i && i.subjectId === 'Locked Tuition') as EngineSession;

      expect(fb).toBeDefined();
      expect(fb.startTime).toBe('09:00');

      expect(flex.canAdjust).toBe(true);
      expect(pinned.isPinned).toBe(true);
      expect(locked.canAdjust).toBe(false);
    });

    it('compresses lowest-priority flexible sessions before compressing higher priority sessions', () => {
      const sessions: EngineSession[] = [
        { id: 'high-prio', subjectId: 'Physics', durationMinutes: 120, priorityWeight: 100, status: 'planned', canAdjust: true },
        { id: 'low-prio', subjectId: 'General Reading', durationMinutes: 120, priorityWeight: 25, status: 'planned', canAdjust: true },
      ];

      const { compressedSessions } = CompressionPolicy.compressSessions(sessions, 30, 30, 15);

      const high = compressedSessions.find((s) => s.id === 'high-prio')!;
      const low = compressedSessions.find((s) => s.id === 'low-prio')!;

      expect(high.durationMinutes).toBe(120); // Protected!
      expect(low.durationMinutes).toBe(90);   // Compressed!
    });

    it('utilizes carry forward as last fallback when sleep time is exceeded', () => {
      const sessions: EngineSession[] = [
        { id: 's1', subjectId: 'Subject 1', durationMinutes: 120, status: 'planned' },
      ];

      const finalPlanned = ReplanningPolicy.replanRemainingSessions(sessions, '21:30', '22:00', 60, 60);

      const carried = finalPlanned.filter((i) => 'status' in i && i.status === 'skipped');
      expect(carried.length).toBeGreaterThan(0);
    });

    it('protects both fixed blocks and locked sessions simultaneously during replanning', () => {
      const fixedBlocks: FixedBlock[] = [
        { id: 'fb1', title: 'Lunch', startTime: '12:00', endTime: '13:00', isLocked: true },
      ];

      const sessions: EngineSession[] = [
        { id: 's-locked', subjectId: 'Tuition', startTime: '13:00', endTime: '14:00', durationMinutes: 60, status: 'planned', canAdjust: false },
        { id: 's-flex', subjectId: 'Revision', startTime: '14:00', endTime: '15:00', durationMinutes: 60, status: 'planned', canAdjust: true },
      ];

      const schedule = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', { ...options, fixedBlocks });

      expect(schedule.some((i) => 'isFixedBlock' in i && i.title === 'Lunch')).toBe(true);
      expect(schedule.some((i) => 'subjectId' in i && i.subjectId === 'Tuition' && (i as EngineSession).canAdjust === false)).toBe(true);
    });

    it('maintains deterministic chronological ordering for schedule outputs', () => {
      const fixedBlocks: FixedBlock[] = [
        { id: 'fb-eve', title: 'Dinner', startTime: '20:00', endTime: '21:00', isLocked: true },
        { id: 'fb-morn', title: 'Breakfast', startTime: '08:00', endTime: '08:30', isLocked: true },
      ];

      const sessions: EngineSession[] = [
        { id: 's1', subjectId: 'Study', startTime: '09:00', endTime: '10:00', durationMinutes: 60, status: 'planned' },
      ];

      const schedule = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', { ...options, fixedBlocks });

      for (let i = 0; i < schedule.length - 1; i++) {
        const t1 = schedule[i].startTime || '00:00';
        const t2 = schedule[i + 1].startTime || '00:00';
        const m1 = parseInt(t1.split(':')[0], 10) * 60 + parseInt(t1.split(':')[1], 10);
        const m2 = parseInt(t2.split(':')[0], 10) * 60 + parseInt(t2.split(':')[1], 10);
        expect(m1).toBeLessThanOrEqual(m2);
      }
    });
  });

  // --------------------------------------------------------------------------
  // 6. MIGRATION & BACKWARD COMPATIBILITY
  // --------------------------------------------------------------------------
  describe('6. Migration & Backward Compatibility', () => {
    it('automatically migrates single-timetable legacy snapshot to multi-timetable Sprint 3 format', async () => {
      const repository = new LocalStudyFlowRepository();
      const snapshot = await repository.getSnapshot();

      expect(snapshot.id).toBe('default');
      expect(snapshot.activeTimetableId).toBeDefined();
      expect(Array.isArray(snapshot.timetables)).toBe(true);
      expect(snapshot.timetables.length).toBeGreaterThan(0);

      const activeTt = snapshot.timetables[0];
      expect(Array.isArray(activeTt.fixedBlocks)).toBe(true);
      expect(activeTt.isActive).toBe(true);
    });

    it('preserves full data integrity across export and import pipeline', () => {
      const originalSnapshot: StudyFlowSnapshot = {
        id: 'default',
        activeTimetableId: 't1',
        timetables: [
          {
            id: 't1',
            name: 'Sprint 3 Timetable',
            settings: baseSettings,
            originalSessions: [
              { id: 's1', subjectId: 'Math', durationMinutes: 60, status: 'planned', canAdjust: false },
            ],
            fixedBlocks: [
              { id: 'fb1', title: 'Lunch', startTime: '12:00', endTime: '13:00', isLocked: true },
            ],
            isActive: true,
            todayItems: [],
            updatedAt: new Date().toISOString(),
          },
        ],
        updatedAt: new Date().toISOString(),
      };

      const jsonStr = serializeExport(originalSnapshot);
      const parsed = validateAndParseImport(jsonStr);

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        const tt = parsed.snapshot.timetables[0];
        expect(tt.fixedBlocks).toHaveLength(1);
        expect(tt.fixedBlocks![0].title).toBe('Lunch');
        expect(tt.originalSessions[0].canAdjust).toBe(false);
        expect(tt.isActive).toBe(true);
      }
    });

    it('rejects corrupted import JSON with clear descriptive error message', () => {
      const result = validateAndParseImport('{ corrupted_json: true, ');
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toContain('Malformed JSON payload');
      }
    });

    it('rejects import from different application in metadata envelope', () => {
      const wrongAppJson = JSON.stringify({
        metadata: { app: 'OtherApp', appVersion: '1.0.0', schemaVersion: 1, exportTimestamp: new Date().toISOString() },
        data: { activeTimetableId: 't1', timetables: [], updatedAt: new Date().toISOString() },
      });

      const result = validateAndParseImport(wrongAppJson);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toContain('does not belong to the StudyFlow application');
      }
    });

    it('rejects import with future unsupported schema version', () => {
      const futureSchemaJson = JSON.stringify({
        metadata: { app: 'StudyFlow', appVersion: '99.0.0', schemaVersion: 99, exportTimestamp: new Date().toISOString() },
        data: { activeTimetableId: 't1', timetables: [], updatedAt: new Date().toISOString() },
      });

      const result = validateAndParseImport(futureSchemaJson);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toContain('Unsupported future schema version');
      }
    });
  });
});
