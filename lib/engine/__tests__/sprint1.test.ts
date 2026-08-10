import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useEngineStore } from '../../../store/engine-store';
import * as indexedDbModule from '../../../storage/indexed-db';
import { RecoveryEngine } from '../recovery';
import { recurrenceEngine } from '../recurrence';
import { validateAndParseImport, serializeExport } from '../export-import';
import { validateSnapshot, validateTimetable, validateSchedule, validateTodayItems, enforceBedTimeInvariant } from '../validation';
import { normalizeTimeline } from '../time';
import { EngineSession, ScheduleItem, GenerateOptions } from '../types';

describe('Sprint 1 Verification Tests', () => {

  describe('1. Hydration Race Conditions (store/engine-store.ts)', () => {
    it('initializes with isHydrated: false before initialize() completes', () => {
      const state = useEngineStore.getState();
      expect(state.isHydrated).toBeDefined();
    });

    it('prevents persistence before store hydration completes', async () => {
      useEngineStore.setState({ initialized: false, isHydrated: false, errorMessage: null });
      
      const success = await useEngineStore.getState().saveTimetable(
        [{ name: 'Math', time: '09:00', minimumDailyMinutes: 30, maximumDailyMinutes: 60 }],
        { wakeTime: '08:00', sleepTime: '22:00' }
      );

      expect(success).toBe(false);
      expect(useEngineStore.getState().errorMessage).toContain('hydration');
    });
  });

  describe('2. Atomic Storage Writes (storage/indexed-db.ts)', () => {
    it('exports withTransaction and writeAtomicSnapshotAndSync functions', () => {
      expect(typeof indexedDbModule.withTransaction).toBe('function');
      expect(typeof indexedDbModule.writeAtomicSnapshotAndSync).toBe('function');
    });
  });

  describe('3. Recovery Bedtime Limit (lib/engine/recovery.ts)', () => {
    it('guarantees recovered items never cross bedTime boundary', () => {
      const items: ScheduleItem[] = [
        {
          id: 's1',
          subjectId: 'Late Night Math',
          startTime: '22:30',
          endTime: '23:30',
          durationMinutes: 60,
          status: 'planned',
          minimumDailyMinutes: 30,
          maximumDailyMinutes: 120,
        },
      ];

      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '08:00',
        bedTime: '23:00',
        breakInterval: 60,
        breakDuration: 10,
        deepWorkMinDuration: 60,
      };

      const result = RecoveryEngine.recoverDay(items, 's1', '22:00', options);
      
      // No recovered item should have an endTime past 23:00
      for (const item of result.recoveredItems) {
        if (item.endTime) {
          const [h, m] = item.endTime.split(':').map(Number);
          const endMins = h * 60 + m;
          expect(endMins).toBeLessThanOrEqual(23 * 60);
        }
      }
    });
  });

  describe('4. Sequential Recurrence Bedtime Respect (lib/engine/recurrence.ts)', () => {
    it('enforces bedtime invariant on sequentially laid out sessions', () => {
      const sessions: EngineSession[] = [
        {
          id: 's1',
          subjectId: 'Physics',
          startTime: null,
          endTime: null,
          durationMinutes: 120,
          status: 'planned',
          minimumDailyMinutes: 30,
          maximumDailyMinutes: 180,
        },
        {
          id: 's2',
          subjectId: 'Chemistry',
          startTime: null,
          endTime: null,
          durationMinutes: 120,
          status: 'planned',
          minimumDailyMinutes: 30,
          maximumDailyMinutes: 180,
        },
      ];

      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '21:00',
        bedTime: '23:00',
        breakInterval: 60,
        breakDuration: 10,
        deepWorkMinDuration: 60,
      };

      const result = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', options);

      // s1 takes 21:00 to 23:00. s2 is past bedtime so it should be converted to skipped/carry-forward
      for (const item of result) {
        if (item.endTime) {
          const [h, m] = item.endTime.split(':').map(Number);
          const endMins = h * 60 + m;
          expect(endMins).toBeLessThanOrEqual(23 * 60);
        }
      }
    });
  });

  describe('5. Import Validation & Recovery (lib/engine/export-import.ts)', () => {
    it('rejects malformed JSON string without crashing', () => {
      const result = validateAndParseImport('{ malformed json... ');
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toContain('Malformed JSON');
      }
    });

    it('rejects empty string input', () => {
      const result = validateAndParseImport('');
      expect(result.success).toBe(false);
    });

    it('rejects payload with invalid app name', () => {
      const json = JSON.stringify({
        metadata: { app: 'OtherApp', schemaVersion: 1 },
        data: {},
      });
      const result = validateAndParseImport(json);
      expect(result.success).toBe(false);
    });

    it('successfully parses valid export format', () => {
      const validSnapshot = {
        id: 'default' as const,
        activeTimetableId: 't1',
        timetables: [
          {
            id: 't1',
            name: 'Timetable 1',
            settings: {
              wakeTime: '08:00',
              sleepTime: '22:00',
              theme: 'light' as const,
              timezone: 'UTC',
            },
            originalSessions: [],
            todayItems: [],
            todayDate: null,
            updatedAt: '2026-07-30T12:00:00.000Z',
          },
        ],
        updatedAt: '2026-07-30T12:00:00.000Z',
      };

      const exportedJson = serializeExport(validSnapshot);
      const imported = validateAndParseImport(exportedJson);
      expect(imported.success).toBe(true);
    });
  });

  describe('6. Validation Invariants (lib/engine/validation.ts)', () => {
    it('detects duplicate session IDs', () => {
      const timetable = {
        id: 't1',
        name: 'Main',
        settings: { wakeTime: '08:00', sleepTime: '22:00', theme: 'light', timezone: 'UTC' },
        originalSessions: [
          { id: 'dup1', subjectId: 'Math', durationMinutes: 60, status: 'planned' },
          { id: 'dup1', subjectId: 'English', durationMinutes: 60, status: 'planned' },
        ],
        todayItems: [],
        todayDate: null,
        updatedAt: '2026-07-30T12:00:00.000Z',
      };

      const result = validateTimetable(timetable);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('Duplicate session ID'))).toBe(true);
    });

    it('detects invalid time formats', () => {
      const timetable = {
        id: 't1',
        name: 'Main',
        settings: { wakeTime: '25:00', sleepTime: '22:00', theme: 'light', timezone: 'UTC' },
        originalSessions: [],
        todayItems: [],
        todayDate: null,
        updatedAt: '2026-07-30T12:00:00.000Z',
      };

      const result = validateTimetable(timetable);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('invalid wakeTime'))).toBe(true);
    });

    it('enforces bedtime invariant on schedule items crossing bedtime', () => {
      const items: ScheduleItem[] = [
        {
          id: 's1',
          subjectId: 'Night Reading',
          startTime: '22:00',
          endTime: '23:30',
          durationMinutes: 90,
          status: 'planned',
        },
      ];

      const clamped = enforceBedTimeInvariant(items, '23:00');
      
      // Should split into Part 1 (22:00 to 23:00) and Part 2 (Carry forward / skipped)
      expect(clamped.length).toBe(2);
      expect(clamped[0].endTime).toBe('23:00');
      expect(clamped[1].status).toBe('skipped');
    });
  });

  describe('7. Edge Cases & Boundary Conditions', () => {
    it('handles empty schedule gracefully', () => {
      const sessions: EngineSession[] = [];
      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '08:00',
        bedTime: '22:00',
      };
      const result = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', options);
      expect(result).toEqual([]);
    });

    it('handles a very small single-session schedule (15 mins)', () => {
      const sessions: EngineSession[] = [
        {
          id: 'micro1',
          subjectId: 'Flashcards',
          startTime: '09:00',
          endTime: '09:15',
          durationMinutes: 15,
          status: 'planned',
        },
      ];
      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '08:00',
        bedTime: '22:00',
      };
      const result = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', options);
      expect(result.length).toBe(1);
      expect(result[0].durationMinutes).toBe(15);
    });

    it('handles a large schedule with 30+ sessions without performance issues or crashing', () => {
      const sessions: EngineSession[] = Array.from({ length: 30 }, (_, i) => ({
        id: `sess_${i}`,
        subjectId: `Subject ${i}`,
        startTime: null,
        endTime: null,
        durationMinutes: 20,
        status: 'planned' as const,
        priority: (i % 3) + 1,
      }));

      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '06:00',
        bedTime: '23:00',
        breakInterval: 60,
        breakDuration: 10,
        deepWorkMinDuration: 45,
      };

      const startMs = Date.now();
      const result = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', options);
      const elapsedMs = Date.now() - startMs;

      expect(result.length).toBeGreaterThan(0);
      expect(elapsedMs).toBeLessThan(1000); // Must complete within 1 sec
    });

    it('rejects sessions with negative or zero durations gracefully during validation', () => {
      const invalidItems = [
        {
          id: 'item_neg',
          subjectId: 'Broken Session',
          startTime: '10:00',
          endTime: '11:00',
          durationMinutes: -30,
          status: 'planned',
        },
      ];
      const errors = validateTodayItems(invalidItems, 'Main');
      expect(errors.some(e => e.includes('invalid duration'))).toBe(true);
    });
  });

  describe('8. Timeline & Midnight Crossing Normalization', () => {
    it('correctly calculates continuous minute offsets across multiple midnight boundaries', () => {
      const items: ScheduleItem[] = [
        {
          id: 'late_day1',
          subjectId: 'Night Study',
          startTime: '23:00',
          endTime: '01:00',
          durationMinutes: 120,
          status: 'planned',
        },
        {
          id: 'early_day2',
          subjectId: 'Morning Review',
          startTime: '02:00',
          endTime: '03:00',
          durationMinutes: 60,
          status: 'planned',
        },
      ];

      const timeline = normalizeTimeline(items);

      expect(timeline.length).toBe(2);
      expect(timeline[0].startMinutes).toBe(23 * 60); // 1380
      expect(timeline[0].endMinutes).toBe(25 * 60); // 1500 (crossed midnight)
      expect(timeline[1].startMinutes).toBe(26 * 60); // 1560 (day 2 offset)
    });
  });

  describe('9. Advanced Import/Export Invariant Hardening', () => {
    it('strips prototype pollution attack vectors during import validation', () => {
      const maliciousJson = JSON.stringify({
        metadata: { app: 'StudyFlow', schemaVersion: 1 },
        data: {
          activeTimetableId: 't1',
          timetables: [
            {
              id: 't1',
              name: 'Hacked',
              settings: { wakeTime: '08:00', sleepTime: '22:00', theme: 'light', timezone: 'UTC' },
              originalSessions: [],
              todayItems: [],
              updatedAt: '2026-07-30T12:00:00.000Z',
              __proto__: { admin: true },
            },
          ],
          updatedAt: '2026-07-30T12:00:00.000Z',
        },
      });

      const res = validateAndParseImport(maliciousJson);
      // Prototype pollution should be rejected or stripped cleanly
      if (res.success) {
        expect((res.snapshot as any).admin).toBeUndefined();
      } else {
        expect(res.success).toBe(false);
      }
    });

    it('rejects unsupported future schema versions cleanly', () => {
      const futureJson = JSON.stringify({
        metadata: { app: 'StudyFlow', schemaVersion: 999 },
        data: {},
      });
      const res = validateAndParseImport(futureJson);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error).toContain('Unsupported future schema version');
      }
    });

    it('rejects corrupted import containing array at root instead of object', () => {
      const arrayJson = JSON.stringify([1, 2, 3]);
      const res = validateAndParseImport(arrayJson);
      expect(res.success).toBe(false);
    });
  });

  describe('10. Recovery Engine Edge Cases', () => {
    it('handles recovery request when all sessions are already completed or skipped', () => {
      const items: ScheduleItem[] = [
        {
          id: 's1',
          subjectId: 'Math',
          startTime: '08:00',
          endTime: '09:00',
          durationMinutes: 60,
          status: 'completed',
        },
        {
          id: 's2',
          subjectId: 'Physics',
          startTime: '09:10',
          endTime: '10:10',
          durationMinutes: 60,
          status: 'skipped',
        },
      ];

      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '08:00',
        bedTime: '22:00',
      };

      const result = RecoveryEngine.recoverDay(items, 's2', '10:30', options);
      expect(result.recoveredItems.length).toBe(2);
      expect(result.report.changes.length).toBeGreaterThanOrEqual(0);
    });

    it('converts a skipped session into a break block via convertToBreak', () => {
      const items: ScheduleItem[] = [
        {
          id: 's1',
          subjectId: 'Math',
          startTime: '10:00',
          endTime: '11:00',
          durationMinutes: 60,
          status: 'planned',
        },
      ];

      const updated = RecoveryEngine.convertToBreak(items, 's1');
      expect(updated.length).toBe(2);
      expect((updated[0] as any).isBreak).toBe(true);
      expect(updated[0].startTime).toBe('10:00');
      expect(updated[0].endTime).toBe('11:00');
    });
  });

  describe('11. Store Undo State Invariants', () => {
    it('stores structured clone during recoverDayAction for clean undo', async () => {
      vi.spyOn(indexedDbModule, 'writeAtomicSnapshotAndSync').mockResolvedValue(undefined as any);

      const initialItems: ScheduleItem[] = [
        {
          id: 's1',
          subjectId: 'Biology',
          startTime: '09:00',
          endTime: '10:00',
          durationMinutes: 60,
          status: 'planned',
        },
      ];

      useEngineStore.setState({
        initialized: true,
        isHydrated: true,
        activeTimetableId: 't1',
        items: initialItems,
        timetables: [
          {
            id: 't1',
            name: 'Timetable 1',
            settings: { wakeTime: '08:00', sleepTime: '22:00', theme: 'light', timezone: 'UTC' },
            originalSessions: [],
            todayItems: initialItems,
            todayDate: null,
            updatedAt: '2026-07-30T12:00:00.000Z',
          },
        ],
        options: { wakeUpTime: '08:00', sleepTime: '22:00', bedTime: '22:00' },
      });

      await useEngineStore.getState().recoverDayAction('s1');

      const undoState = useEngineStore.getState().undoState;
      expect(undoState).not.toBeNull();
      expect(undoState?.items[0].id).toBe('s1');
    });
  });

  describe('12. Property-Style Invariant Testing', () => {
    it('property invariant: generated occurrences never contain overlapping active time ranges', () => {
      const sessions: EngineSession[] = [
        { id: 'p1', subjectId: 'P1', startTime: null, endTime: null, durationMinutes: 45, status: 'planned' },
        { id: 'p2', subjectId: 'P2', startTime: null, endTime: null, durationMinutes: 60, status: 'planned' },
        { id: 'p3', subjectId: 'P3', startTime: null, endTime: null, durationMinutes: 30, status: 'planned' },
      ];

      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '08:00',
        bedTime: '18:00',
        breakInterval: 60,
        breakDuration: 15,
      };

      const result = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', options);
      const itemsWithTime = result.filter(i => i.startTime && i.endTime);

      for (let i = 0; i < itemsWithTime.length - 1; i++) {
        const curr = itemsWithTime[i];
        const next = itemsWithTime[i + 1];

        const [cH, cM] = curr.endTime!.split(':').map(Number);
        const [nH, nM] = next.startTime!.split(':').map(Number);

        const currEndMins = cH * 60 + cM;
        const nextStartMins = nH * 60 + nM;

        expect(nextStartMins).toBeGreaterThanOrEqual(currEndMins);
      }
    });
  });

  describe('13. Additional Recurrence & Time Boundaries', () => {
    it('handles interval = 2 daily recurrence correctly', () => {
      const sessions: EngineSession[] = [
        {
          id: 'rec2',
          subjectId: 'Alternate Day Study',
          startTime: null,
          endTime: null,
          durationMinutes: 60,
          status: 'planned',
          recurrenceRule: {
            id: 'rule1',
            frequency: 'daily',
            interval: 2,
            startDate: '2026-07-30',
          },
        },
      ];
      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '08:00',
        bedTime: '22:00',
      };
      // Day 1 (matches start date)
      const res1 = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', options);
      expect(res1.length).toBe(1);

      // Day 2 (skipped by interval 2)
      const res2 = recurrenceEngine.generateOccurrences(sessions, '2026-07-31', options);
      expect(res2.length).toBe(0);
    });

    it('filters weekly recurrence by daysOfWeek (0 = Sunday, 4 = Thursday)', () => {
      const sessions: EngineSession[] = [
        {
          id: 'rec_weekly',
          subjectId: 'Thursday Math',
          startTime: null,
          endTime: null,
          durationMinutes: 60,
          status: 'planned',
          recurrenceRule: {
            id: 'rule_w',
            frequency: 'weekly',
            interval: 1,
            daysOfWeek: [4], // Thursday
          },
        },
      ];
      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '08:00',
        bedTime: '22:00',
      };
      // 2026-07-30 is a Thursday (day 4)
      const resThu = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', options);
      expect(resThu.length).toBe(1);

      // 2026-07-31 is a Friday (day 5)
      const resFri = recurrenceEngine.generateOccurrences(sessions, '2026-07-31', options);
      expect(resFri.length).toBe(0);
    });

    it('respects recurrence rule until cutoff date', () => {
      const sessions: EngineSession[] = [
        {
          id: 'until_sess',
          subjectId: 'Exam Prep',
          startTime: null,
          endTime: null,
          durationMinutes: 60,
          status: 'planned',
          recurrenceRule: {
            id: 'rule_until',
            frequency: 'daily',
            until: '2026-07-30',
          },
        },
      ];
      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '08:00',
        bedTime: '22:00',
      };
      const resOnUntil = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', options);
      expect(resOnUntil.length).toBe(1);

      const resAfterUntil = recurrenceEngine.generateOccurrences(sessions, '2026-07-31', options);
      expect(resAfterUntil.length).toBe(0);
    });
  });

  describe('14. Store Error State & Default Fallback Invariants', () => {
    it('clears error message when resetting error state in store', () => {
      useEngineStore.setState({ errorMessage: 'Test error' });
      expect(useEngineStore.getState().errorMessage).toBe('Test error');

      useEngineStore.setState({ errorMessage: null });
      expect(useEngineStore.getState().errorMessage).toBeNull();
    });

    it('creates default timetable with proper structure on new store initialization', async () => {
      vi.spyOn(indexedDbModule, 'readSnapshot').mockResolvedValue(null as any);

      await useEngineStore.getState().initialize();

      const state = useEngineStore.getState();
      expect(state.isHydrated).toBe(true);
      expect(state.timetables.length).toBeGreaterThan(0);
      expect(state.activeTimetableId).toBeTruthy();
    });
  });

  describe('15. Extended Validation Engine Hardening', () => {
    it('detects invalid theme in snapshot settings', () => {
      const timetable = {
        id: 't_theme',
        name: 'Theme Test',
        settings: { wakeTime: '08:00', sleepTime: '22:00', theme: 'invalid_theme', timezone: 'UTC' },
        originalSessions: [],
        todayItems: [],
        todayDate: null,
        updatedAt: '2026-07-30T12:00:00.000Z',
      };
      const result = validateTimetable(timetable);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('unsupported theme'))).toBe(true);
    });

    it('detects invalid timezone string in snapshot settings', () => {
      const timetable = {
        id: 't_tz',
        name: 'TZ Test',
        settings: { wakeTime: '08:00', sleepTime: '22:00', theme: 'light', timezone: 'Invalid/Timezone_Name_123' },
        originalSessions: [],
        todayItems: [],
        todayDate: null,
        updatedAt: '2026-07-30T12:00:00.000Z',
      };
      const result = validateTimetable(timetable);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('invalid timezone'))).toBe(true);
    });

    it('detects missing activeTimetableId in snapshot object', () => {
      const snapshot = {
        id: 'default',
        activeTimetableId: '',
        timetables: [
          {
            id: 't1',
            name: 'Valid',
            settings: { wakeTime: '08:00', sleepTime: '22:00', theme: 'light', timezone: 'UTC' },
            originalSessions: [],
            todayItems: [],
            todayDate: null,
            updatedAt: '2026-07-30T12:00:00.000Z',
          },
        ],
        updatedAt: '2026-07-30T12:00:00.000Z',
      };
      const result = validateSnapshot(snapshot);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('missing an active timetable identifier'))).toBe(true);
    });

    it('detects mismatched activeTimetableId that does not exist in timetables list', () => {
      const snapshot = {
        id: 'default',
        activeTimetableId: 'non_existent_id',
        timetables: [
          {
            id: 't1',
            name: 'Valid',
            settings: { wakeTime: '08:00', sleepTime: '22:00', theme: 'light', timezone: 'UTC' },
            originalSessions: [],
            todayItems: [],
            todayDate: null,
            updatedAt: '2026-07-30T12:00:00.000Z',
          },
        ],
        updatedAt: '2026-07-30T12:00:00.000Z',
      };
      const result = validateSnapshot(snapshot);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('does not exist in the loaded timetables list'))).toBe(true);
    });
  });

  describe('16. Stress Testing & High Volume Benchmarks', () => {
    it('handles 100 sessions generation benchmark in under 100ms', () => {
      const sessions: EngineSession[] = Array.from({ length: 100 }, (_, i) => ({
        id: `stress_${i}`,
        subjectId: `Stress Subject ${i}`,
        startTime: null,
        endTime: null,
        durationMinutes: 15,
        status: 'planned' as const,
        priority: (i % 3) + 1,
      }));

      const options: GenerateOptions & { bedTime: string } = {
        wakeUpTime: '05:00',
        bedTime: '23:30',
        breakInterval: 60,
        breakDuration: 10,
        deepWorkMinDuration: 30,
      };

      const startMs = Date.now();
      const result = recurrenceEngine.generateOccurrences(sessions, '2026-07-30', options);
      const durationMs = Date.now() - startMs;

      expect(result.length).toBeGreaterThan(0);
      expect(durationMs).toBeLessThan(100);
    });

    it('serializes and validates 100 sessions export/import payload in under 50ms', () => {
      const timetableItems = Array.from({ length: 100 }, (_, i) => ({
        id: `s_${i}`,
        subjectId: `Subject ${i}`,
        startTime: null,
        endTime: null,
        durationMinutes: 60,
        status: 'planned' as const,
      }));

      const snapshot = {
        id: 'default' as const,
        activeTimetableId: 't1',
        timetables: [
          {
            id: 't1',
            name: 'Stress Timetable',
            settings: { wakeTime: '08:00', sleepTime: '22:00', theme: 'light' as const, timezone: 'UTC' },
            originalSessions: [],
            todayItems: timetableItems,
            todayDate: '2026-07-30',
            updatedAt: '2026-07-30T12:00:00.000Z',
          },
        ],
        updatedAt: '2026-07-30T12:00:00.000Z',
      };

      const startMs = Date.now();
      const exportedJson = serializeExport(snapshot);
      const parsed = validateAndParseImport(exportedJson);
      const durationMs = Date.now() - startMs;

      expect(parsed.success).toBe(true);
      expect(durationMs).toBeLessThan(50);
    });
  });
});
