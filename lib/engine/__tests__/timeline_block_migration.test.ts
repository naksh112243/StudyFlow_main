import { describe, it, expect, vi } from 'vitest';
import {
  normalizeToTimelineBlock,
  isStudyBlock,
  isFixedBlock,
  isBreakBlock,
  isExamBlock,
  isMeetingBlock,
  isTravelBlock,
  isCustomBlock,
  isFreeTimeBlock,
  isTimelineBlock,
  assertExhaustive,
  TimelineBlock,
  StudySessionBlock,
  FixedBlock,
  BreakBlock,
  FreeTimeBlock,
  ScheduleItem,
} from '../types';
import { TimelineAnalyzer } from '../TimelineAnalyzer';
import { FatigueModel } from '../FatigueModel';
import { DistributionAnalyzer } from '../DistributionAnalyzer';
import { QualityEvaluator } from '../QualityEvaluator';
import { validateAndParseImport, serializeExport } from '../export-import';
import { deriveAppState } from '../view-state';

describe('TimelineBlock Architectural Migration & System Boundary Tests', () => {
  describe('1. Fast Pass-Through & Normalization Optimization', () => {
    it('returns the exact same object reference if the input is already a valid TimelineBlock', () => {
      const normalizedBlock: StudySessionBlock = {
        id: 'block-1',
        title: 'Physics Study',
        type: 'study',
        startTime: '09:00',
        endTime: '10:00',
        durationMinutes: 60,
        status: 'planned',
        subjectId: 'Physics',
        priority: 1,
        priorityWeight: 80,
        cognitiveLoad: 'heavy',
        isDeepWork: true,
        canAdjust: true,
        minimumDailyMinutes: 30,
        maximumDailyMinutes: 90,
      };

      const result = normalizeToTimelineBlock(normalizedBlock);
      expect(result).toBe(normalizedBlock); // Identical reference pass-through
    });

    it('normalizes legacy raw study session object without type field', () => {
      const legacySession = {
        id: 'legacy-1',
        subjectId: 'Chemistry',
        startTime: '10:00',
        endTime: '11:00',
        durationMinutes: 60,
        status: 'planned' as const,
      };

      const result = normalizeToTimelineBlock(legacySession);
      expect(result.type).toBe('study');
      expect(result.title).toBe('Chemistry');
      expect(result.id).toBe('legacy-1');
      expect(isStudyBlock(result)).toBe(true);
    });

    it('normalizes legacy fixed block object with isFixed flag', () => {
      const legacyFixed = {
        id: 'fixed-1',
        title: 'Lunch Break',
        startTime: '12:00',
        endTime: '13:00',
        durationMinutes: 60,
        isFixed: true,
        repeatDays: [1, 2, 3, 4, 5],
      };

      const result = normalizeToTimelineBlock(legacyFixed);
      expect(result.type).toBe('fixed');
      expect(isFixedBlock(result)).toBe(true);
    });

    it('normalizes legacy break block object with isBreak flag', () => {
      const legacyBreak = {
        id: 'break-1',
        title: 'Rest',
        startTime: '11:00',
        endTime: '11:15',
        durationMinutes: 15,
        isBreak: true,
      };

      const result = normalizeToTimelineBlock(legacyBreak);
      expect(result.type).toBe('break');
      expect(isBreakBlock(result)).toBe(true);
    });
  });

  describe('2. Comprehensive Discriminator Type Guards', () => {
    it('isStudyBlock accurately identifies study blocks', () => {
      const block: StudySessionBlock = {
        id: 's1',
        title: 'Math',
        type: 'study',
        startTime: '08:00',
        endTime: '09:00',
        durationMinutes: 60,
        status: 'planned',
        subjectId: 'Math',
        priority: 1,
        priorityWeight: 50,
        cognitiveLoad: 'medium',
        isDeepWork: false,
        canAdjust: true,
        minimumDailyMinutes: 30,
        maximumDailyMinutes: 60,
      };
      expect(isStudyBlock(block)).toBe(true);
      expect(isFixedBlock(block)).toBe(false);
      expect(isBreakBlock(block)).toBe(false);
    });

    it('isFixedBlock accurately identifies fixed blocks', () => {
      const block: FixedBlock = {
        id: 'f1',
        title: 'Gym',
        type: 'fixed',
        startTime: '07:00',
        endTime: '08:00',
        durationMinutes: 60,
        repeatDays: [1, 3, 5],
      };
      expect(isFixedBlock(block)).toBe(true);
      expect(isStudyBlock(block)).toBe(false);
    });

    it('isBreakBlock accurately identifies break blocks', () => {
      const block: BreakBlock = {
        id: 'b1',
        title: 'Short Break',
        type: 'break',
        startTime: '10:00',
        endTime: '10:10',
        durationMinutes: 10,
        isBreak: true,
      };
      expect(isBreakBlock(block)).toBe(true);
      expect(isStudyBlock(block)).toBe(false);
    });

    it('isExamBlock identifies exam blocks', () => {
      const block: TimelineBlock = {
        id: 'e1',
        title: 'Midterm Exam',
        type: 'exam',
        startTime: '09:00',
        endTime: '11:00',
        durationMinutes: 120,
      };
      expect(isExamBlock(block)).toBe(true);
      expect(isStudyBlock(block)).toBe(false);
    });

    it('isMeetingBlock identifies meeting blocks', () => {
      const block: TimelineBlock = {
        id: 'm1',
        title: 'Group Study Meeting',
        type: 'meeting',
        startTime: '14:00',
        endTime: '15:00',
        durationMinutes: 60,
      };
      expect(isMeetingBlock(block)).toBe(true);
    });

    it('isTravelBlock identifies travel blocks', () => {
      const block: TimelineBlock = {
        id: 't1',
        title: 'Commute',
        type: 'travel',
        startTime: '17:00',
        endTime: '17:30',
        durationMinutes: 30,
      };
      expect(isTravelBlock(block)).toBe(true);
    });

    it('isCustomBlock identifies custom blocks', () => {
      const block: TimelineBlock = {
        id: 'c1',
        title: 'Personal Project',
        type: 'custom',
        startTime: '18:00',
        endTime: '19:00',
        durationMinutes: 60,
      };
      expect(isCustomBlock(block)).toBe(true);
    });

    it('isFreeTimeBlock accurately identifies free time gap items', () => {
      const freeBlock: FreeTimeBlock = {
        id: 'free-1',
        title: 'Free Time',
        startTime: '11:00',
        endTime: '12:00',
        durationMinutes: 60,
        isFreeTime: true,
      };
      expect(isFreeTimeBlock(freeBlock)).toBe(true);
      expect(isStudyBlock(freeBlock as unknown as TimelineBlock)).toBe(false);
    });

    it('isTimelineBlock validates general block integrity', () => {
      expect(isTimelineBlock({ type: 'study', id: '1' })).toBe(true);
      expect(isTimelineBlock({ type: 'fixed', id: '2' })).toBe(true);
      expect(isTimelineBlock({ type: 'invalid_type' })).toBe(false);
      expect(isTimelineBlock(null)).toBe(false);
      expect(isTimelineBlock('string')).toBe(false);
    });
  });

  describe('3. Engine Operation Native on TimelineBlock[]', () => {
    it('TimelineAnalyzer executes cleanly on native TimelineBlock[] array', () => {
      const items: ScheduleItem[] = [
        {
          id: 's1',
          title: 'Math',
          type: 'study',
          startTime: '09:00',
          endTime: '10:00',
          durationMinutes: 60,
          status: 'planned',
          subjectId: 'Math',
          priority: 1,
          priorityWeight: 50,
          cognitiveLoad: 'medium',
          isDeepWork: false,
          canAdjust: true,
          minimumDailyMinutes: 30,
          maximumDailyMinutes: 60,
        },
        {
          id: 'b1',
          title: 'Break',
          type: 'break',
          startTime: '10:00',
          endTime: '10:15',
          durationMinutes: 15,
          isBreak: true,
        },
        {
          id: 's2',
          title: 'Physics',
          type: 'study',
          startTime: '10:15',
          endTime: '11:15',
          durationMinutes: 60,
          status: 'planned',
          subjectId: 'Physics',
          priority: 1,
          priorityWeight: 50,
          cognitiveLoad: 'heavy',
          isDeepWork: true,
          canAdjust: true,
          minimumDailyMinutes: 30,
          maximumDailyMinutes: 60,
        },
      ];

      const report = TimelineAnalyzer.analyzeTimeline(items);
      expect(report.score).toBeGreaterThanOrEqual(0);
      expect(report.score).toBeLessThanOrEqual(100);
      expect(Array.isArray(report.explanations)).toBe(true);
    });

    it('FatigueModel evaluates fatigue accurately across diverse TimelineBlock types', () => {
      const items: ScheduleItem[] = [
        {
          id: 's1',
          title: 'Algorithm Design',
          type: 'study',
          startTime: '09:00',
          endTime: '10:30',
          durationMinutes: 90,
          status: 'planned',
          subjectId: 'Algo',
          priority: 1,
          priorityWeight: 90,
          cognitiveLoad: 'heavy',
          isDeepWork: true,
          canAdjust: true,
          minimumDailyMinutes: 30,
          maximumDailyMinutes: 90,
        },
        {
          id: 'b1',
          title: 'Coffee Break',
          type: 'break',
          startTime: '10:30',
          endTime: '10:50',
          durationMinutes: 20,
          isBreak: true,
        },
        {
          id: 'm1',
          title: 'Project Sync',
          type: 'meeting',
          startTime: '11:00',
          endTime: '11:30',
          durationMinutes: 30,
        },
      ];

      const result = FatigueModel.analyzeFatigue(items);
      expect(result.fatigueLevels.length).toBe(3);
      expect(result.fatigueRiskPenalty).toBeGreaterThanOrEqual(0);
    });

    it('DistributionAnalyzer correctly categorizes subject distribution from study and exam blocks', () => {
      const items: ScheduleItem[] = [
        {
          id: 's1',
          title: 'Bio',
          type: 'study',
          startTime: '09:00',
          endTime: '10:00',
          durationMinutes: 60,
          status: 'planned',
          subjectId: 'Biology',
          priority: 1,
          priorityWeight: 50,
          cognitiveLoad: 'medium',
          isDeepWork: false,
          canAdjust: true,
          minimumDailyMinutes: 30,
          maximumDailyMinutes: 60,
        },
        {
          id: 'e1',
          title: 'Chemistry Exam',
          type: 'exam',
          startTime: '10:15',
          endTime: '11:15',
          durationMinutes: 60,
          subjectId: 'Chemistry',
        },
      ];

      const res = DistributionAnalyzer.analyzeDistribution(items);
      expect(res.score).toBe(100);
      expect(res.distributionPenalty).toBe(0);
    });

    it('QualityEvaluator evaluates overall schedule cleanly using native type guards', () => {
      const items: ScheduleItem[] = [
        {
          id: 's1',
          title: 'History',
          type: 'study',
          startTime: '08:00',
          endTime: '09:00',
          durationMinutes: 60,
          status: 'planned',
          subjectId: 'History',
          priority: 1,
          priorityWeight: 50,
          cognitiveLoad: 'medium',
          isDeepWork: false,
          canAdjust: true,
          minimumDailyMinutes: 30,
          maximumDailyMinutes: 60,
        },
      ];

      const report = QualityEvaluator.evaluate(items, { bedTime: '22:00' });
      expect(report.overallScore).toBeGreaterThan(0);
      expect(report.sleepProtection).toBe(100);
    });
  });

  describe('4. Export / Import System Boundary Isolation', () => {
    it('serializeExport produces export containing normalized blocks', () => {
      const snapshot = {
        id: 'default',
        activeTimetableId: 't1',
        timetables: [
          {
            id: 't1',
            name: 'Primary Plan',
            settings: {
              wakeTime: '07:00',
              sleepTime: '23:00',
              theme: 'light' as const,
              timezone: 'Asia/Kolkata',
            },
            originalSessions: [
              {
                id: 'orig-1',
                title: 'Maths',
                type: 'study' as const,
                subjectId: 'Maths',
                startTime: '08:00',
                endTime: null,
                durationMinutes: 60,
                status: 'planned' as const,
                priority: 1,
                priorityWeight: 50,
                cognitiveLoad: 'medium' as const,
                isDeepWork: false,
                canAdjust: true,
                minimumDailyMinutes: 30,
                maximumDailyMinutes: 60,
              },
            ],
            fixedBlocks: [],
            isActive: true,
            todayItems: [],
            todayDate: '2026-07-30',
            updatedAt: '2026-07-30T00:00:00.000Z',
          },
        ],
        updatedAt: '2026-07-30T00:00:00.000Z',
      };

      const jsonStr = serializeExport(snapshot);
      expect(jsonStr).toContain('Primary Plan');
      expect(jsonStr).toContain('Maths');

      const parsed = validateAndParseImport(jsonStr);
      expect(parsed.success).toBe(true);
      expect(parsed.snapshot?.timetables[0].originalSessions[0].subjectId).toBe('Maths');
    });

    it('validateAndParseImport normalizes legacy import JSON payloads automatically at boundary', () => {
      const legacyExportJson = JSON.stringify({
        metadata: {
          app: 'StudyFlow',
          appVersion: '1.0.0',
          schemaVersion: 1,
          exportTimestamp: '2026-07-30T00:00:00.000Z',
        },
        data: {
          id: 'default',
          activeTimetableId: 'legacy-t',
          timetables: [
            {
              id: 'legacy-t',
              name: 'Legacy Timetable',
              settings: { wakeTime: '06:00', sleepTime: '22:00', theme: 'dark' },
              originalSessions: [
                { id: 'legacy-s', subjectId: 'Sanskrit', startTime: '07:00', durationMinutes: 45, status: 'planned' },
              ],
              fixedBlocks: [
                { id: 'legacy-f', title: 'Morning Prayer', startTime: '06:00', endTime: '06:30', isFixed: true },
              ],
              isActive: true,
              todayItems: [],
              todayDate: '2026-07-30',
              updatedAt: '2026-07-30T00:00:00.000Z',
            },
          ],
          updatedAt: '2026-07-30T00:00:00.000Z',
        },
      });

      const parseResult = validateAndParseImport(legacyExportJson);
      expect(parseResult.success).toBe(true);
      const tt = parseResult.snapshot?.timetables[0];
      expect(tt?.originalSessions[0].subjectId).toBe('Sanskrit');
    });
  });

  describe('5. View State Derivation Safety', () => {
    it('deriveAppState resolves correct state without error for study, break, freetime, and empty states', () => {
      expect(deriveAppState([], false)).toBe('empty');

      const studyItem: ScheduleItem = {
        id: 's1',
        title: 'Physics',
        type: 'study',
        startTime: '08:00',
        endTime: '09:00',
        durationMinutes: 60,
        status: 'planned',
        subjectId: 'Physics',
        priority: 1,
        priorityWeight: 50,
        cognitiveLoad: 'medium',
        isDeepWork: false,
        canAdjust: true,
        minimumDailyMinutes: 30,
        maximumDailyMinutes: 60,
      };

      expect(deriveAppState([studyItem], true, '08:30')).toBe('study');

      const breakItem: ScheduleItem = {
        id: 'b1',
        title: 'Break',
        type: 'break',
        startTime: '09:00',
        endTime: '09:15',
        durationMinutes: 15,
        isBreak: true,
      };

      expect(deriveAppState([studyItem, breakItem], true, '09:05')).toBe('break');

      const freeTimeItem: FreeTimeBlock = {
        id: 'free-1',
        title: 'Free Time',
        startTime: '10:00',
        endTime: '11:00',
        durationMinutes: 60,
        isFreeTime: true,
      };

      expect(deriveAppState([studyItem, freeTimeItem], true, '10:30')).toBe('freetime');
    });
  });

  describe('6. Exhaustive Check & Extensibility Invariants', () => {
    it('assertExhaustive throws helpful descriptive error when given unhandled block type', () => {
      const invalid = { type: 'unsupported_future_block' } as unknown as never;
      expect(() => assertExhaustive(invalid)).toThrow('Unexpected TimelineBlock type');
    });
  });
});
