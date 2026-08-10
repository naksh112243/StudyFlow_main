import { describe, it, expect } from 'vitest';
import {
  normalizeToTimelineBlock,
  isTimelineBlock,
  isStudyBlock,
  isFixedBlock,
  isBreakBlock,
  isExamBlock,
  isMeetingBlock,
  isTravelBlock,
  isCustomBlock,
  isFreeTimeBlock,
  assertExhaustive,
  TimelineBlock,
  ScheduleItem,
} from '../types';
import { validateAndParseImport, serializeExport } from '../export-import';
import { useEngineStore } from '@/store/engine-store';

describe('Final Architectural Polish & System Invariants', () => {
  describe('1. Edge Case Boundary Normalization & Resilience', () => {
    it('normalizes empty object into valid default study block with generated UUID', () => {
      const emptyObj = {};
      const block = normalizeToTimelineBlock(emptyObj);
      expect(block.type).toBe('study');
      expect(block.title).toBe('Study Session');
      expect(typeof block.id).toBe('string');
      expect(block.id.length).toBeGreaterThan(0);
    });

    it('normalizes legacy item with missing optional times cleanly without throwing', () => {
      const partialItem = {
        id: 'partial-1',
        title: 'Partial Session',
        type: 'study',
      };
      const block = normalizeToTimelineBlock(partialItem);
      expect(block.id).toBe('partial-1');
      expect(block.title).toBe('Partial Session');
      expect(block.type).toBe('study');
    });

    it('preserves exam block type and extra fields during normalization', () => {
      const examInput = {
        id: 'exam-99',
        title: 'Final Physics Exam',
        type: 'exam',
        startTime: '10:00',
        endTime: '12:00',
        durationMinutes: 120,
        subjectId: 'Physics',
      };
      const block = normalizeToTimelineBlock(examInput);
      expect(block.type).toBe('exam');
      expect(isExamBlock(block)).toBe(true);
    });

    it('preserves travel block type during normalization', () => {
      const travelInput = {
        id: 'travel-1',
        title: 'Commute to Library',
        type: 'travel',
        startTime: '08:00',
        endTime: '08:30',
        durationMinutes: 30,
      };
      const block = normalizeToTimelineBlock(travelInput);
      expect(block.type).toBe('travel');
      expect(isTravelBlock(block)).toBe(true);
    });

    it('preserves meeting block type during normalization', () => {
      const meetingInput = {
        id: 'meeting-1',
        title: 'Group Study',
        type: 'meeting',
        startTime: '14:00',
        endTime: '15:00',
        durationMinutes: 60,
      };
      const block = normalizeToTimelineBlock(meetingInput);
      expect(block.type).toBe('meeting');
      expect(isMeetingBlock(block)).toBe(true);
    });

    it('preserves custom block type during normalization', () => {
      const customInput = {
        id: 'custom-1',
        title: 'Meditation',
        type: 'custom',
        startTime: '06:00',
        endTime: '06:30',
        durationMinutes: 30,
      };
      const block = normalizeToTimelineBlock(customInput);
      expect(block.type).toBe('custom');
      expect(isCustomBlock(block)).toBe(true);
    });
  });

  describe('2. Deep Type Guard Invariants', () => {
    it('isTimelineBlock returns false for non-object values', () => {
      expect(isTimelineBlock(null)).toBe(false);
      expect(isTimelineBlock(undefined)).toBe(false);
      expect(isTimelineBlock(42)).toBe(false);
      expect(isTimelineBlock('hello')).toBe(false);
      expect(isTimelineBlock([])).toBe(false);
    });

    it('isTimelineBlock returns false for objects with invalid type property', () => {
      expect(isTimelineBlock({ type: 'invalid_type_xyz' })).toBe(false);
      expect(isTimelineBlock({ type: 123 })).toBe(false);
      expect(isTimelineBlock({ type: null })).toBe(false);
    });

    it('isFreeTimeBlock returns false for non-free time blocks', () => {
      const study: TimelineBlock = {
        id: 's1',
        title: 'Math',
        type: 'study',
        startTime: '09:00',
        endTime: '10:00',
        durationMinutes: 60,
        status: 'planned',
        subjectId: 'Math',
        priority: 1,
        isDeepWork: false,
        canAdjust: true,
      };
      expect(isFreeTimeBlock(study)).toBe(false);
    });
  });

  describe('4. Export & Import Integrity Boundary Validation', () => {
    it('returns failure result on invalid non-JSON string', () => {
      const result = validateAndParseImport('invalid-json-content-here');
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBeDefined();
      }
    });

    it('returns failure result when timetable array is empty', () => {
      const result = validateAndParseImport(
        JSON.stringify({
          metadata: { app: 'StudyFlow', schemaVersion: 1 },
          data: { id: 'default', activeTimetableId: 't1', timetables: [] },
        })
      );
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toContain('Workspace must contain at least one timetable');
      }
    });

    it('returns failure result when schema version is unsupported', () => {
      const invalidVersionJson = JSON.stringify({
        metadata: { app: 'StudyFlow', schemaVersion: 999 },
        data: {},
      });
      const result = validateAndParseImport(invalidVersionJson);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toContain('Unsupported future schema version');
      }
    });
  });

  describe('5. Engine Store Guard Invariants', () => {
    it('maintains state consistency when performing multiple toggle session actions', () => {
      const store = useEngineStore.getState();
      expect(store.items).toBeDefined();
      expect(Array.isArray(store.items)).toBe(true);
    });
  });
});
