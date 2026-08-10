import { describe, it, expect } from 'vitest';
import { adjustTodaySchedule } from '../adjuster';
import { generateTodaySchedule } from '../generator';
import { completeSession } from '../completion';
import { EngineSession, FixedBlock, ScheduleItem, GenerateOptions } from '../types';
import { useEngineStore } from '@/store/engine-store';

describe('Prompt 2 - Deterministic Manual Adjustment', () => {
  const defaultOptions: GenerateOptions & { bedTime: string } = {
    wakeUpTime: '08:00',
    bedTime: '23:59',
  };

  const sampleSessions: EngineSession[] = [
    {
      id: 's1',
      title: 'Math',
      type: 'study',
      subjectId: 'math',
      durationMinutes: 60,
      startTime: '08:00',
      endTime: '09:00',
      status: 'planned'
    },
    {
      id: 's2',
      title: 'Physics',
      type: 'study',
      subjectId: 'physics',
      durationMinutes: 60,
      startTime: '09:00',
      endTime: '10:00',
      status: 'planned'
    },
    {
      id: 's3',
      title: 'History',
      type: 'study',
      subjectId: 'history',
      durationMinutes: 30,
      startTime: '10:00',
      endTime: '10:30',
      status: 'planned'
    }
  ];

  it('TEST 1: NO ADJUSTMENT = NO CHANGE', () => {
    const initial = generateTodaySchedule(sampleSessions, defaultOptions);
    expect(initial.length).toBe(3);
    expect(initial[0].startTime).toBe('08:00');
    expect(initial[1].startTime).toBe('09:00');
    expect(initial[2].startTime).toBe('10:00');
  });

  it('TEST 2: EXPLICIT ADJUSTMENT', () => {
    const initial = generateTodaySchedule(sampleSessions, defaultOptions);
    // Explicit call to adjust
    const adjusted = adjustTodaySchedule(initial, { currentTime: '08:30' }, defaultOptions);
    expect(adjusted[0].startTime).toBe('08:30');
    expect(adjusted[1].startTime).toBe('09:30');
    expect(adjusted[2].startTime).toBe('10:30');
  });

  it('TEST 3: DETERMINISM', () => {
    const initial = generateTodaySchedule(sampleSessions, defaultOptions);
    const adjusted1 = adjustTodaySchedule(initial, { currentTime: '11:15' }, defaultOptions);
    const adjusted2 = adjustTodaySchedule(initial, { currentTime: '11:15' }, defaultOptions);
    expect(adjusted1).toEqual(adjusted2);
  });

  it('TEST 4: FIXED BLOCK IMMUTABILITY', () => {
    const fixedBlock: FixedBlock = {
      id: 'f1',
      type: 'fixed',
      title: 'Lunch',
      startTime: '12:00',
      endTime: '13:00',
      durationMinutes: 60,
      isLocked: true
    };
    const optionsWithFixed = { ...defaultOptions, fixedBlocks: [fixedBlock] };
    const initial = generateTodaySchedule(sampleSessions, optionsWithFixed);
    
    const lunchBefore = initial.find(i => (i as any).title === 'Lunch') as FixedBlock;
    expect(lunchBefore.startTime).toBe('12:00');
    expect(lunchBefore.endTime).toBe('13:00');

    const adjusted = adjustTodaySchedule(initial, { currentTime: '11:30' }, optionsWithFixed);
    const lunchAfter = adjusted.find(i => (i as any).title === 'Lunch') as FixedBlock;
    
    // Fixed block shouldn't have moved
    expect(lunchAfter.startTime).toBe('12:00');
    expect(lunchAfter.endTime).toBe('13:00');
  });

  it('TEST 5: NO OVERLAP WITH FIXED BLOCKS', () => {
    const fixedBlock: FixedBlock = {
      id: 'f1',
      type: 'fixed',
      title: 'Lunch',
      startTime: '12:00',
      endTime: '13:00',
      durationMinutes: 60,
      isLocked: true
    };
    const optionsWithFixed = { ...defaultOptions, fixedBlocks: [fixedBlock] };
    
    // Total 150 minutes of study. If we start at 11:00, 
    // 11:00 - 12:00 (Math, 60m)
    // 12:00 - 13:00 (Lunch)
    // 13:00 - 14:00 (Physics, 60m)
    // 14:00 - 14:30 (History, 30m)
    const initial = generateTodaySchedule(sampleSessions, optionsWithFixed);
    const adjusted = adjustTodaySchedule(initial, { currentTime: '11:00' }, optionsWithFixed);

    const math = adjusted.find(i => (i as EngineSession).subjectId === 'math') as EngineSession;
    const physics = adjusted.find(i => (i as EngineSession).subjectId === 'physics') as EngineSession;

    expect(math.startTime).toBe('11:00');
    expect(math.endTime).toBe('12:00');
    
    // Physics must hop over Lunch
    expect(physics.startTime).toBe('13:00');
    expect(physics.endTime).toBe('14:00');
  });

  it('TEST 6: SLEEP BOUNDARY', () => {
    const initial = generateTodaySchedule(sampleSessions, defaultOptions);
    // 150 mins total. Start at 22:30 with bedTime 23:59.
    // 22:30 -> Math ends at 23:30 (60 mins)
    // 23:30 -> Physics has only 29 mins left before 23:59 (bedTime).
    // Physics will be truncated to 29 mins.
    // History will be marked as skipped (Carry Forward).
    const adjusted = adjustTodaySchedule(initial, { currentTime: '22:30' }, defaultOptions);
    
    const history = adjusted.find(i => (i as any).title === 'History' || (i as any).subjectId === 'history') as EngineSession;
    expect(history.status).toBe('skipped');
    expect(history.startTime).toBeNull();
  });

  it('TEST 7: ORIGINAL TIMETABLE PRESERVATION', () => {
    // This is managed by the store (todayOriginalItems). 
    // We can simulate store state:
    const storeOriginal = generateTodaySchedule(sampleSessions, defaultOptions);
    const storeDisplayed = adjustTodaySchedule(storeOriginal, { currentTime: '12:00' }, defaultOptions);
    
    expect(storeOriginal[0].startTime).toBe('08:00'); // remains safe
    expect(storeDisplayed[0].startTime).toBe('12:00'); // adjusted
  });

  it('TEST 8: COMPLETION PRESERVATION', () => {
    const initial = generateTodaySchedule(sampleSessions, defaultOptions);
    const s1_id = initial.find(i => (i as EngineSession).subjectId === 'math')!.id;
    const completed = completeSession(initial, s1_id, '09:00', defaultOptions);
    
    // Adjust from 11:00
    const adjusted = adjustTodaySchedule(completed, { currentTime: '11:00' }, defaultOptions);
    
    const s1 = adjusted.find(i => i.id === s1_id) as EngineSession;
    expect(s1.status).toBe('completed');
    expect(s1.startTime).toBe('08:00'); // Completed items shouldn't move
    
    const s2_id = initial.find(i => (i as EngineSession).subjectId === 'physics')!.id;
    const s2 = adjusted.find(i => i.id === s2_id) as EngineSession;
    expect(s2.startTime).toBe('11:00'); // Remaining items should shift
  });

  it('TEST 9: NO AUTOMATIC ADJUSTMENT', () => {
    const initial = generateTodaySchedule(sampleSessions, defaultOptions);
    // When completing a session, it shouldn't shift subsequent sessions
    const s1_id = initial.find(i => (i as EngineSession).subjectId === 'math')!.id;
    const completed = completeSession(initial, s1_id, '10:00', defaultOptions);
    
    const s2_id = initial.find(i => (i as EngineSession).subjectId === 'physics')!.id;
    const s2 = completed.find(i => i.id === s2_id) as EngineSession;
    // S2 shouldn't automatically shift to 10:00. It stays at its original 09:00.
    expect(s2.startTime).toBe('09:00');
  });

});
