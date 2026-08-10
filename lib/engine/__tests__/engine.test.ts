import { describe, it, expect } from 'vitest';
import { 
  generateTodaySchedule, 
  adjustTodaySchedule, 
  completeSession, 
  skipSession, 
  calculateProgress,
  isDayCompleted,
  resetDay,
  validateSchedule,
  validateSnapshot,
  validateTimetable,
  serializeExport,
  validateAndParseImport,
  timeToMinutes,
  minutesToTime,
  addMinutes,
  getDuration,
  normalizeTimeline,
  detectOverlap,
  RecoveryEngine,
  recurrenceEngine
} from '../index';
import { EngineSession, GenerateOptions, ScheduleItem, BreakBlock, FreeTimeBlock } from '../types';
import { StudyFlowSnapshot, TimetableData } from '@/storage/types';

describe('StudyFlow Scheduling Engine & Time Utilities', () => {
  const sampleSessions: EngineSession[] = [
    {
      id: 's1',
      subjectId: 'math',
      startTime: null,
      endTime: null,
      durationMinutes: 60,
      status: 'planned',
      isDeepWork: true,
      priority: 1
    },
    {
      id: 's2',
      subjectId: 'physics',
      startTime: null,
      endTime: null,
      durationMinutes: 45,
      status: 'planned',
      isDeepWork: false,
      priority: 2
    },
    {
      id: 's3',
      subjectId: 'history',
      startTime: null,
      endTime: null,
      durationMinutes: 30,
      status: 'planned',
      isDeepWork: false,
      priority: 3
    }
  ];

  const defaultOptions: GenerateOptions = {
    wakeUpTime: '08:00',
    breakInterval: 60,
    breakDuration: 10,
    deepWorkMinDuration: 60
  };

  describe('Core Time Utilities', () => {
    it('correctly converts time strings to minutes', () => {
      expect(timeToMinutes('00:00')).toBe(0);
      expect(timeToMinutes('01:30')).toBe(90);
      expect(timeToMinutes('12:00')).toBe(720);
      expect(timeToMinutes('23:59')).toBe(1439);
    });

    it('correctly converts minutes to time strings', () => {
      expect(minutesToTime(0)).toBe('00:00');
      expect(minutesToTime(90)).toBe('01:30');
      expect(minutesToTime(720)).toBe('12:00');
      expect(minutesToTime(1439)).toBe('23:59');
    });

    it('handles minutes to time rollover past 24 hours', () => {
      expect(minutesToTime(1440)).toBe('00:00');
      expect(minutesToTime(1500)).toBe('01:00');
      expect(minutesToTime(2880)).toBe('00:00');
    });

    it('handles negative minutes normalization', () => {
      expect(minutesToTime(-60)).toBe('23:00');
      expect(minutesToTime(-1440)).toBe('00:00');
    });

    it('adds minutes correctly', () => {
      expect(addMinutes('08:00', 30)).toBe('08:30');
      expect(addMinutes('23:30', 45)).toBe('00:15');
      expect(addMinutes('12:00', 1440)).toBe('12:00');
    });

    it('computes durations correctly', () => {
      expect(getDuration('08:00', '09:30')).toBe(90);
      expect(getDuration('23:00', '01:00')).toBe(120); // crossed midnight
      expect(getDuration('12:00', '12:00')).toBe(0);
    });
  });

  describe('Timeline Normalization and Overlap Detection', () => {
    it('normalizes a continuous daily timeline without midnight crossing', () => {
      const items = [
        { id: '1', startTime: '08:00', endTime: '09:00', durationMinutes: 60 },
        { id: '2', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
      ];
      const normalized = normalizeTimeline(items);
      expect(normalized.length).toBe(2);
      expect(normalized[0].startMinutes).toBe(480);
      expect(normalized[0].endMinutes).toBe(540);
      expect(normalized[1].startMinutes).toBe(540);
      expect(normalized[1].endMinutes).toBe(600);
    });

    it('normalizes a timeline with single session crossing midnight', () => {
      const items = [
        { id: '1', startTime: '23:30', endTime: '00:30', durationMinutes: 60 },
      ];
      const normalized = normalizeTimeline(items);
      expect(normalized[0].startMinutes).toBe(1410);
      expect(normalized[0].endMinutes).toBe(1470);
    });

    it('normalizes multiple sequential sessions crossing midnight', () => {
      const items = [
        { id: '1', startTime: '22:00', endTime: '23:30', durationMinutes: 90 },
        { id: '2', startTime: '23:30', endTime: '00:30', durationMinutes: 60 },
        { id: '3', startTime: '00:30', endTime: '02:00', durationMinutes: 90 },
        { id: '4', startTime: '02:00', endTime: '09:00', durationMinutes: 420 },
      ];
      const normalized = normalizeTimeline(items);
      expect(normalized[0].startMinutes).toBe(1320);
      expect(normalized[0].endMinutes).toBe(1410);
      expect(normalized[1].startMinutes).toBe(1410);
      expect(normalized[1].endMinutes).toBe(1470);
      expect(normalized[2].startMinutes).toBe(1470);
      expect(normalized[2].endMinutes).toBe(1560);
      expect(normalized[3].startMinutes).toBe(1560);
      expect(normalized[3].endMinutes).toBe(1980);
    });

    it('detects overlap in standard timeline', () => {
      const items = [
        { id: '1', startTime: '08:00', endTime: '09:30', durationMinutes: 90 },
        { id: '2', startTime: '09:15', endTime: '10:00', durationMinutes: 45 },
      ];
      const normalized = normalizeTimeline(items);
      const errors = detectOverlap(normalized);
      expect(errors.length).toBe(1);
      expect(errors[0]).toContain('overlaps with previous session');
    });

    it('does not flag adjacent sessions as overlapping', () => {
      const items = [
        { id: '1', startTime: '08:00', endTime: '09:00', durationMinutes: 60 },
        { id: '2', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
      ];
      const normalized = normalizeTimeline(items);
      const errors = detectOverlap(normalized);
      expect(errors.length).toBe(0);
    });
  });

  describe('Schedule Generation', () => {
    it('generates a normal day schedule without automatic breaks', () => {
      const items = generateTodaySchedule(sampleSessions, defaultOptions);
      
      expect(items.length).toBe(3);
      expect((items[0] as EngineSession).subjectId).toBe('math');
      expect((items[0] as EngineSession).startTime).toBe('08:00');
      expect((items[0] as EngineSession).endTime).toBe('09:00');
      
      expect((items[1] as EngineSession).subjectId).toBe('physics');
      expect((items[1] as EngineSession).startTime).toBe('09:00');
      expect((items[1] as EngineSession).endTime).toBe('09:45');
      
      expect((items[2] as EngineSession).subjectId).toBe('history');
      expect((items[2] as EngineSession).startTime).toBe('09:45');
      expect((items[2] as EngineSession).endTime).toBe('10:15');
      
      const valid = validateSchedule(items);
      expect(valid.valid).toBe(true);
    });

    it('safely handles empty sessions during generation', () => {
      const items = generateTodaySchedule([], defaultOptions);
      expect(items).toEqual([]);
    });
  });

  describe('Schedule Custom Adjustment & Dynamic Shifting', () => {
    it('adjusts schedule for a late wake (Just Woke)', () => {
      const initial = generateTodaySchedule(sampleSessions, defaultOptions);
      const adjusted = adjustTodaySchedule(initial, { currentTime: '09:00' }, { ...defaultOptions, bedTime: '23:59' });
      
      expect((adjusted[0] as EngineSession).startTime).toBe('09:00');
      expect('isBreak' in adjusted[1]).toBe(true);
      expect((adjusted[1] as BreakBlock).startTime).toBe('10:00');
      
      const valid = validateSchedule(adjusted);
      expect(valid.valid).toBe(true);
    });

    it('compresses or drops sessions for deep work protection', () => {
      const initial = generateTodaySchedule(sampleSessions, defaultOptions);
      const adjusted = adjustTodaySchedule(initial, { currentTime: '08:00' }, { ...defaultOptions, bedTime: '09:50' });
      
      expect(adjusted.length).toBeGreaterThan(0);
      const s1 = adjusted.find(i => (i as EngineSession).subjectId === 'math') as EngineSession;
      expect(s1.durationMinutes).toBe(60); 
    });

    it('handles skip session by shifting remaining schedule', () => {
      const initial = generateTodaySchedule(sampleSessions, defaultOptions);
      const s1_id = initial.find(i => (i as EngineSession).subjectId === 'math')!.id;
      const skipped = skipSession(initial, s1_id, '08:00', { ...defaultOptions, bedTime: '23:59' });
      
      const s1 = skipped.find(i => i.id === s1_id) as EngineSession;
      expect(s1.status).toBe('skipped');
      
      const s2 = skipped.find(i => (i as EngineSession).subjectId === 'physics') as EngineSession;
      expect(s2.startTime).toBe('08:00');
    });

    it('handles complete session and generates free time if completed early', () => {
      const initial = generateTodaySchedule(sampleSessions, defaultOptions);
      const s1_id = initial.find(i => (i as EngineSession).subjectId === 'math')!.id;
      const completed = completeSession(initial, s1_id, '08:45', { ...defaultOptions, bedTime: '23:59' });
      
      const s1 = completed.find(i => i.id === s1_id) as EngineSession;
      expect(s1.status).toBe('completed');
      
      const freeTime = completed.find(i => 'isFreeTime' in i) as FreeTimeBlock;
      expect(freeTime).toBeDefined();
      expect(freeTime.durationMinutes).toBe(15);
      expect(freeTime.startTime).toBe('08:45');
      expect(freeTime.endTime).toBe('09:00');
    });
  });

  describe('Progress Tracking & Reset Day', () => {
    it('calculates progress percentage correctly', () => {
      let items = generateTodaySchedule(sampleSessions, defaultOptions);
      let prog = calculateProgress(items);
      expect(prog.totalPlannedMinutes).toBe(135);
      expect(prog.completedMinutes).toBe(0);
      
      const s1_id = items.find(i => (i as EngineSession).subjectId === 'math')!.id;
      items = completeSession(items, s1_id, '09:00', defaultOptions);
      prog = calculateProgress(items);
      expect(prog.completedMinutes).toBe(60);
      expect(prog.percentage).toBe(Math.round((60/135)*100));
    });

    it('detects when all planned activities of the day are completed', () => {
      let items = generateTodaySchedule(sampleSessions, defaultOptions);
      expect(isDayCompleted(items)).toBe(false);
      
      const s1_id = items.find(i => (i as EngineSession).subjectId === 'math')!.id;
      items = completeSession(items, s1_id, '09:00', defaultOptions);
      
      const s2_id = items.find(i => (i as EngineSession).subjectId === 'physics')!.id;
      items = completeSession(items, s2_id, '10:00', defaultOptions);
      
      const s3_id = items.find(i => (i as EngineSession).subjectId === 'history')!.id;
      items = completeSession(items, s3_id, '11:00', defaultOptions);
      
      expect(isDayCompleted(items)).toBe(true);
    });
    
    it('resets day cleanly back to a fresh planned schedule', () => {
      const fresh = resetDay(sampleSessions, defaultOptions);
      expect(fresh.length).toBe(3);
      expect((fresh[0] as EngineSession).status).toBe('planned');
    });
  });

  describe('Midnight-Crossing Validation Pipeline', () => {
    it('successfully validates a continuous timeline crossing midnight', () => {
      const items: ScheduleItem[] = [
        {
          id: 'item-1',
          subjectId: 'Session-1',
          startTime: '22:00',
          endTime: '23:30',
          durationMinutes: 90,
          status: 'planned'
        },
        {
          id: 'item-2',
          subjectId: 'Session-2',
          startTime: '23:30',
          endTime: '00:30',
          durationMinutes: 60,
          status: 'planned'
        },
        {
          id: 'item-3',
          subjectId: 'Session-3',
          startTime: '00:30',
          endTime: '02:00',
          durationMinutes: 90,
          status: 'planned'
        }
      ];

      const res = validateSchedule(items);
      expect(res.valid).toBe(true);
      expect(res.errors.length).toBe(0);
    });

    it('rejects an overlapping schedule that crosses midnight', () => {
      const items: ScheduleItem[] = [
        {
          id: 'item-1',
          subjectId: 'Session-1',
          startTime: '23:00',
          endTime: '00:30',
          durationMinutes: 90,
          status: 'planned'
        },
        {
          id: 'item-2',
          subjectId: 'Session-2',
          startTime: '00:15',
          endTime: '01:30',
          durationMinutes: 75,
          status: 'planned'
        }
      ];

      const res = validateSchedule(items);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('overlaps'))).toBe(true);
    });

    it('auto-computes missing endTime during schedule validation', () => {
      const items: ScheduleItem[] = [
        {
          id: 'item-1',
          subjectId: 'Session-1',
          startTime: '23:30',
          endTime: null,
          durationMinutes: 60,
          status: 'planned'
        },
        {
          id: 'item-2',
          subjectId: 'Session-2',
          startTime: '00:30',
          endTime: '01:30',
          durationMinutes: 60,
          status: 'planned'
        }
      ];

      const res = validateSchedule(items);
      expect(res.valid).toBe(true);
      expect(res.errors.length).toBe(0);
    });
  });

  describe('Durable Snapshot & Timetable Structural Validation', () => {
    const validTimetable: TimetableData = {
      id: 't-1',
      name: 'Main Semester Plan',
      settings: {
        wakeTime: '06:00',
        sleepTime: '23:00',
        theme: 'natural',
        timezone: 'UTC'
      },
      originalSessions: [
        {
          id: 'os-1',
          subjectId: 'chemistry',
          startTime: '09:00',
          endTime: '10:00',
          durationMinutes: 60,
          status: 'planned',
          minimumDailyMinutes: 30,
          maximumDailyMinutes: 120
        }
      ],
      todayItems: [],
      todayDate: '2026-07-17',
      updatedAt: '2026-07-17T23:00:00Z'
    };

    const validSnapshot: StudyFlowSnapshot = {
      id: 'default',
      activeTimetableId: 't-1',
      timetables: [validTimetable],
      updatedAt: '2026-07-17T23:00:00Z'
    };

    it('passes structural validation with a perfectly correct snapshot', () => {
      const res = validateSnapshot(validSnapshot);
      expect(res.valid).toBe(true);
      expect(res.errors.length).toBe(0);
    });

    it('rejects snapshots missing active timetable IDs', () => {
      const invalid = { ...validSnapshot, activeTimetableId: '' };
      const res = validateSnapshot(invalid);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('active timetable'))).toBe(true);
    });

    it('rejects snapshots referencing non-existent active timetables', () => {
      const invalid = { ...validSnapshot, activeTimetableId: 't-999' };
      const res = validateSnapshot(invalid);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('does not exist'))).toBe(true);
    });

    it('rejects timetables with invalid timezone values', () => {
      const invalidTimetable = {
        ...validTimetable,
        settings: { ...validTimetable.settings, timezone: 'Invalid/Zone' }
      };
      const res = validateTimetable(invalidTimetable);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('timezone'))).toBe(true);
    });

    it('rejects timetables with invalid/overlapping original sessions', () => {
      const invalidTimetable = {
        ...validTimetable,
        originalSessions: [
          {
            id: 'os-1',
            subjectId: 'chemistry',
            startTime: '09:00',
            endTime: '10:00',
            durationMinutes: 60,
            status: 'planned'
          },
          {
            id: 'os-2',
            subjectId: 'biology',
            startTime: '09:30', // Overlaps
            endTime: '10:30',
            durationMinutes: 60,
            status: 'planned'
          }
        ]
      };
      const res = validateTimetable(invalidTimetable);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('overlaps with previous'))).toBe(true);
    });

    it('rejects timetables with invalid min/max session daily allocation rules', () => {
      const invalidTimetable = {
        ...validTimetable,
        originalSessions: [
          {
            id: 'os-1',
            subjectId: 'chemistry',
            startTime: '09:00',
            endTime: '10:00',
            durationMinutes: 60,
            status: 'planned',
            minimumDailyMinutes: 100,
            maximumDailyMinutes: 50 // Minimum greater than maximum
          }
        ]
      };
      const res = validateTimetable(invalidTimetable);
      expect(res.valid).toBe(false);
      expect(res.errors.some(e => e.includes('exceeding maximum daily minutes'))).toBe(true);
    });
  });

  describe('Durable Importer, Exporter & Schema Migrations', () => {
    const sampleSnapshot: StudyFlowSnapshot = {
      id: 'default',
      activeTimetableId: 't-1',
      timetables: [
        {
          id: 't-1',
          name: 'Semester Plan',
          settings: {
            wakeTime: '06:00',
            sleepTime: '23:00',
            theme: 'natural',
            timezone: 'UTC'
          },
          originalSessions: [
            {
              id: 'os-1',
              subjectId: 'chemistry',
              startTime: '09:00',
              endTime: null, // Test automatic calculation during serialization
              durationMinutes: 60,
              status: 'planned'
            }
          ],
          todayItems: [],
          todayDate: null,
          updatedAt: '2026-07-17T23:00:00Z'
        }
      ],
      updatedAt: '2026-07-17T23:00:00Z'
    };

    it('serializes snapshot into a compliant JSON export string', () => {
      const exportedStr = serializeExport(sampleSnapshot);
      const parsed = JSON.parse(exportedStr);
      
      expect(parsed.metadata).toBeDefined();
      expect(parsed.metadata.app).toBe('StudyFlow');
      expect(parsed.metadata.schemaVersion).toBe(1);
      
      // Verify automatic endTime completion on original sessions
      const chemistrySession = parsed.data.timetables[0].originalSessions[0];
      expect(chemistrySession.endTime).toBe('10:00');
    });

    it('imports correct JSON export file and performs round-trip cleanly', () => {
      const exportedStr = serializeExport(sampleSnapshot);
      const importResult = validateAndParseImport(exportedStr);
      
      expect(importResult.success).toBe(true);
      if (importResult.success) {
        expect(importResult.snapshot.activeTimetableId).toBe('t-1');
        expect(importResult.snapshot.timetables[0].originalSessions[0].endTime).toBe('10:00');
      }
    });

    it('resiliently imports older legacy file formats lacking metadata envelop', () => {
      const legacyRawData = {
        activeTimetableId: 't-legacy',
        timetables: [
          {
            id: 't-legacy',
            name: 'Legacy Plan',
            settings: {
              wakeTime: '07:00',
              sleepTime: '22:00',
              theme: 'light',
              timezone: 'UTC'
            },
            originalSessions: [
              {
                id: 'os-legacy',
                subjectId: 'old-study',
                startTime: '08:00',
                durationMinutes: 45
              }
            ],
            todayItems: []
          }
        ]
      };

      const legacyJsonStr = JSON.stringify(legacyRawData);
      const importResult = validateAndParseImport(legacyJsonStr);
      
      expect(importResult.success).toBe(true);
      if (importResult.success) {
        expect(importResult.snapshot.activeTimetableId).toBe('t-legacy');
        const importedSession = importResult.snapshot.timetables[0].originalSessions[0];
        // Checked auto recovery of status, min/max allocations and computed endTime
        expect(importedSession.status).toBe('planned');
        expect(importedSession.endTime).toBe('08:45');
        expect(importedSession.minimumDailyMinutes).toBe(30);
      }
    });

    it('fails gracefully when importing future unsupported schema versions', () => {
      const futurePayload = {
        metadata: {
          app: 'StudyFlow',
          appVersion: '2.0.0',
          schemaVersion: 999, // Unbelievably high schema version
          exportTimestamp: new Date().toISOString()
        },
        data: {}
      };

      const futureJsonStr = JSON.stringify(futurePayload);
      const importResult = validateAndParseImport(futureJsonStr);
      
      expect(importResult.success).toBe(false);
      if (!importResult.success) {
        expect(importResult.error).toContain('Unsupported future schema version');
      }
    });

    it('fails gracefully when parsing completely corrupted/malformed JSON strings', () => {
      const corruptedJson = '{ invalid-json-payload-here, ,,';
      const importResult = validateAndParseImport(corruptedJson);
      
      expect(importResult.success).toBe(false);
      if (!importResult.success) {
        expect(importResult.error).toContain('Malformed JSON');
      }
    });

    it('fails gracefully with clear error on empty or null strings', () => {
      const importResult = validateAndParseImport('');
      expect(importResult.success).toBe(false);
    });

    it('prevents prototype pollution inside JSON payloads', () => {
      const hazardousPayload = '{"metadata": {"app": "StudyFlow", "schemaVersion": 1, "appVersion": "1.0", "exportTimestamp": "now"}, "data": {"activeTimetableId": "t-1", "__proto__": {"polluted": true}, "timetables": []}}';
      const importResult = validateAndParseImport(hazardousPayload);
      expect(importResult.success).toBe(false);
    });
  });

  describe('Sleep Time as Immutable Hard Boundary Regression Tests', () => {
    it('normal generation ensures no scheduled items exist past bedTime', () => {
      const sessions: EngineSession[] = [
        {
          id: 'os-1',
          subjectId: 'Physics',
          startTime: '09:00',
          endTime: '11:00',
          durationMinutes: 120,
          status: 'planned'
        },
        {
          id: 'os-2',
          subjectId: 'Math',
          startTime: '14:00',
          endTime: '16:00',
          durationMinutes: 120,
          status: 'planned'
        }
      ];

      const options = {
        wakeUpTime: '06:00',
        bedTime: '22:00',
        breakInterval: 60,
        breakDuration: 10
      };

      const result = recurrenceEngine.generateOccurrences(sessions, '2026-07-20', options);
      
      // Ensure no items end after bedtime
      for (const item of result) {
        if (item.endTime) {
          expect(timeToMinutes(item.endTime)).toBeLessThanOrEqual(timeToMinutes(options.bedTime));
        }
      }
    });

    it('heavy workload handles compression and carry-forward correctly under bedTime', () => {
      const sessions: EngineSession[] = [
        {
          id: 'os-1',
          subjectId: 'Physics Heavy',
          startTime: '09:00',
          durationMinutes: 240, // 4 hours
          status: 'planned',
          cognitiveLoad: 'heavy'
        },
        {
          id: 'os-2',
          subjectId: 'Math Heavy',
          startTime: '14:00',
          durationMinutes: 240, // 4 hours
          status: 'planned',
          cognitiveLoad: 'heavy'
        },
        {
          id: 'os-3',
          subjectId: 'Chemistry Heavy',
          startTime: '19:00',
          durationMinutes: 240, // 4 hours
          status: 'planned',
          cognitiveLoad: 'heavy'
        }
      ];

      const options = {
        wakeUpTime: '06:00',
        bedTime: '13:00', // Bedtime extremely early (4 hours total available study time starting at 09:00)
        breakInterval: 60,
        breakDuration: 10
      };

      const originalSchedule = recurrenceEngine.generateOccurrences(sessions, '2026-07-20', options);
      const physics_id = originalSchedule.find(i => (i as EngineSession).subjectId === 'Physics Heavy')!.id;

      // Trigger recovery on the first session as skipped to activate scheduling/compression optimization
      const recoveryResult = RecoveryEngine.recoverDay(
        originalSchedule,
        physics_id,
        '09:00',
        options
      );

      const recovered = recoveryResult.recoveredItems;

      // No recovered item must exceed bedtime
      for (const item of recovered) {
        if (item.endTime) {
          expect(timeToMinutes(item.endTime)).toBeLessThanOrEqual(timeToMinutes(options.bedTime));
        }
      }

      // Overflown items should be skipped/carried forward
      const skippedItems = recovered.filter(item => 'status' in item && item.status === 'skipped');
      expect(skippedItems.length).toBeGreaterThan(0);
    });

    it('late-day recovery truncates, splits, compresses, or carries forward safely', () => {
      const initialSchedule: ScheduleItem[] = [
        {
          id: 'session-1',
          subjectId: 'Evening Physics',
          startTime: '21:00',
          endTime: '21:50',
          durationMinutes: 50,
          status: 'planned'
        },
        {
          id: 'session-2',
          subjectId: 'Night Math',
          startTime: '21:50',
          endTime: '22:40',
          durationMinutes: 50,
          status: 'planned'
        }
      ];

      const options = {
        wakeUpTime: '06:00',
        bedTime: '22:00',
        breakInterval: 60,
        breakDuration: 10
      };

      // Trigger recovery at 21:30 when bedtime is 22:00
      const recoveryResult = RecoveryEngine.recoverDay(
        initialSchedule,
        'session-1',
        '21:30',
        options
      );

      const recovered = recoveryResult.recoveredItems;

      // No recovered item must exceed bedtime
      for (const item of recovered) {
        if (item.endTime) {
          expect(timeToMinutes(item.endTime)).toBeLessThanOrEqual(timeToMinutes(options.bedTime));
        }
      }
    });

    it('multiple sequential skip / recovery events do not shift bedtime boundaries', () => {
      let schedule: ScheduleItem[] = [
        {
          id: 'session-1',
          subjectId: 'Physics',
          startTime: '09:00',
          endTime: '10:00',
          durationMinutes: 60,
          status: 'planned'
        },
        {
          id: 'session-2',
          subjectId: 'Math',
          startTime: '10:00',
          endTime: '11:00',
          durationMinutes: 60,
          status: 'planned'
        },
        {
          id: 'session-3',
          subjectId: 'Chemistry',
          startTime: '11:00',
          endTime: '12:00',
          durationMinutes: 60,
          status: 'planned'
        }
      ];

      const options = {
        wakeUpTime: '06:00',
        bedTime: '11:30', // Custom bedtime boundary
        breakInterval: 60,
        breakDuration: 10
      };

      // First recovery event
      const recovery1 = RecoveryEngine.recoverDay(schedule, 'session-1', '09:30', options);
      schedule = recovery1.recoveredItems;

      for (const item of schedule) {
        if (item.endTime) {
          expect(timeToMinutes(item.endTime)).toBeLessThanOrEqual(timeToMinutes(options.bedTime));
        }
      }

      // Second recovery event
      const recovery2 = RecoveryEngine.recoverDay(schedule, 'session-2', '10:15', options);
      schedule = recovery2.recoveredItems;

      for (const item of schedule) {
        if (item.endTime) {
          expect(timeToMinutes(item.endTime)).toBeLessThanOrEqual(timeToMinutes(options.bedTime));
        }
      }
    });
  });
});
