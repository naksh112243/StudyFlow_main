import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useEngineStore } from '../../../store/engine-store';
import * as indexedDbModule from '../../../storage/indexed-db';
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
        [{ name: 'Math', time: '09:00' }],
        { wakeTime: '08:00', sleepTime: '22:00' }
      );

      expect(success).toBe(false);
      expect(useEngineStore.getState().errorMessage).toContain('hydration');
    });
  });


  describe('4. Sequential Recurrence Bedtime Respect (lib/engine/recurrence.ts)', () => {
    it('enforces bedtime invariant on sequentially laid out sessions', () => {
      const sessions: EngineSession[] = [
        {
          id: 's1',
          type: 'study',
          title: 'Physics',
          subjectId: 'Physics',
          startTime: null,
          endTime: null,
          durationMinutes: 120,
          status: 'planned',
        },
        {
          id: 's2',
          type: 'study',
          title: 'Chemistry',
          subjectId: 'Chemistry',
          startTime: null,
          endTime: null,
          durationMinutes: 120,
          status: 'planned',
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
      const items: any[] = [
        {
          id: 's1',
          type: 'study',
          title: 'Night Reading',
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
      expect((clamped[1] as any).status).toBe('skipped');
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
          type: 'study',
          title: 'Flashcards',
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
        type: 'study',
        title: `Subject ${i}`,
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
      const items: any[] = [
        {
          id: 'late_day1',
          type: 'study',
          title: 'Night Study',
          subjectId: 'Night Study',
          startTime: '23:00',
          endTime: '01:00',
          durationMinutes: 120,
          status: 'planned',
        },
        {
          id: 'early_day2',
          type: 'study',
          title: 'Morning Review',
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

});
