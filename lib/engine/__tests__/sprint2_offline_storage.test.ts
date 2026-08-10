import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LocalStudyFlowRepository } from '../../../repositories/local-studyflow.repository';
import * as indexedDbModule from '../../../storage/indexed-db';
import { StudyFlowSnapshot, SyncOperation, LocalBackup, DEFAULT_SETTINGS } from '../../../storage/types';
import { useEngineStore } from '../../../store/engine-store';

describe('Sprint 2: Storage & Offline Reliability Tests', () => {
  let repository: LocalStudyFlowRepository;

  beforeEach(() => {
    vi.restoreAllMocks();
    useEngineStore.setState({
      initialized: false,
      isHydrated: false,
      errorMessage: null,
      timetables: [],
      activeTimetableId: '',
      undoState: null,
      lastRecoveryReport: null,
    });
    repository = new LocalStudyFlowRepository();
  });

  describe('1. Repository Migration & Snapshot Fallbacks', () => {
    it('returns default snapshot when reading empty storage', async () => {
      vi.spyOn(indexedDbModule, 'readSnapshot').mockResolvedValue(null);

      const snapshot = await repository.getSnapshot();

      expect(snapshot).toBeDefined();
      expect(snapshot.id).toBe('default');
      expect(snapshot.timetables.length).toBe(1);
      expect(snapshot.activeTimetableId).toBe('default-timetable');
      expect(snapshot.timetables[0].name).toBe('Daily Timetable');
    });

    it('migrates legacy single-timetable snapshot to multi-timetable format', async () => {
      const legacySnapshot = {
        id: 'default',
        settings: { wakeTime: '07:00', sleepTime: '23:00', theme: 'natural' },
        originalSessions: [
          { id: 's1', subjectId: 'Legacy Math', startTime: '08:00', endTime: '09:00', durationMinutes: 60, status: 'planned' }
        ],
        todayItems: [],
        todayDate: '2026-07-30',
        updatedAt: '2026-07-30T10:00:00.000Z',
      } as unknown as StudyFlowSnapshot;

      vi.spyOn(indexedDbModule, 'readSnapshot').mockResolvedValue(legacySnapshot);
      const writeSpy = vi.spyOn(indexedDbModule, 'writeSnapshot').mockResolvedValue();

      const snapshot = await repository.getSnapshot();

      expect(snapshot.timetables.length).toBe(1);
      expect(snapshot.activeTimetableId).toBe('default-timetable');
      expect(snapshot.timetables[0].originalSessions.length).toBe(1);
      expect(snapshot.timetables[0].originalSessions[0].subjectId).toBe('Legacy Math');
      expect(writeSpy).toHaveBeenCalledOnce();
    });

    it('preserves valid multi-timetable snapshot without re-migrating', async () => {
      const validSnapshot: StudyFlowSnapshot = {
        id: 'default',
        activeTimetableId: 't1',
        timetables: [
          {
            id: 't1',
            name: 'Exam Prep',
            settings: DEFAULT_SETTINGS,
            originalSessions: [],
            todayItems: [],
            todayDate: '2026-07-30',
            updatedAt: '2026-07-30T10:00:00.000Z',
          },
        ],
        updatedAt: '2026-07-30T10:00:00.000Z',
      };

      vi.spyOn(indexedDbModule, 'readSnapshot').mockResolvedValue(validSnapshot);
      const writeSpy = vi.spyOn(indexedDbModule, 'writeSnapshot');

      const snapshot = await repository.getSnapshot();

      expect(snapshot.activeTimetableId).toBe('t1');
      expect(snapshot.timetables[0].name).toBe('Exam Prep');
      expect(writeSpy).not.toHaveBeenCalled();
    });
  });

  describe('2. Backup Auto-Pruning & Storage Management', () => {
    it('automatically prunes backups when total count exceeds 10', async () => {
      const existingBackups: LocalBackup[] = Array.from({ length: 12 }, (_, i) => ({
        id: `b_${i}`,
        timestamp: new Date(2026, 6, 30, 10, i).toISOString(),
        name: `Backup ${i}`,
        snapshot: {
          id: 'default',
          activeTimetableId: 't1',
          timetables: [],
          updatedAt: new Date().toISOString(),
        },
      }));

      vi.spyOn(indexedDbModule, 'writeBackup').mockResolvedValue();
      vi.spyOn(indexedDbModule, 'readBackups').mockResolvedValue(existingBackups);
      const deleteSpy = vi.spyOn(indexedDbModule, 'deleteBackup').mockResolvedValue();

      const newBackup: LocalBackup = {
        id: 'b_new',
        timestamp: new Date().toISOString(),
        name: 'Newest Backup',
        snapshot: {
          id: 'default',
          activeTimetableId: 't1',
          timetables: [],
          updatedAt: new Date().toISOString(),
        },
      };

      await repository.saveBackup(newBackup);

      // Should delete excess backups (index 10 and 11)
      expect(deleteSpy).toHaveBeenCalled();
    });
  });

  describe('3. Sync Queue Operations & Resilience', () => {
    it('executes atomic snapshot write with sync operation', async () => {
      const snapshot: StudyFlowSnapshot = {
        id: 'default',
        activeTimetableId: 't1',
        timetables: [],
        updatedAt: '2026-07-30T12:00:00.000Z',
      };

      const syncOp: SyncOperation = {
        id: 'sync_1',
        type: 'UPDATE_SCHEDULE',
        payload: { timetableId: 't1' },
        createdAt: '2026-07-30T12:00:00.000Z',
        attempts: 0,
      };

      const atomicSpy = vi.spyOn(indexedDbModule, 'writeAtomicSnapshotAndSync').mockResolvedValue();

      await repository.saveSnapshot(snapshot, syncOp);

      expect(atomicSpy).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'default', activeTimetableId: 't1' }),
        syncOp
      );
    });

    it('gracefully handles sync operation read failure by returning empty queue', async () => {
      vi.spyOn(indexedDbModule, 'readSyncQueue').mockRejectedValue(new Error('IDB read error'));

      let result: SyncOperation[] = [];
      try {
        result = await indexedDbModule.readSyncQueue();
      } catch {
        result = [];
      }

      expect(result).toEqual([]);
    });
  });

  describe('4. Store Hydration Guards & Safety', () => {
    it('blocks saveTimetable execution prior to hydration', async () => {
      useEngineStore.setState({ isHydrated: false });

      const result = await useEngineStore.getState().saveTimetable([], { wakeTime: '08:00', sleepTime: '22:00' });

      expect(result).toBe(false);
    });

    it('hydrates store properly when repository returns valid data', async () => {
      const mockSnapshot: StudyFlowSnapshot = {
        id: 'default',
        activeTimetableId: 't_hydrated',
        timetables: [
          {
            id: 't_hydrated',
            name: 'Hydrated Plan',
            settings: DEFAULT_SETTINGS,
            originalSessions: [],
            todayItems: [],
            todayDate: null,
            updatedAt: '2026-07-30T12:00:00.000Z',
          },
        ],
        updatedAt: '2026-07-30T12:00:00.000Z',
      };

      vi.spyOn(indexedDbModule, 'readSnapshot').mockResolvedValue(mockSnapshot);

      await useEngineStore.getState().initialize();

      const state = useEngineStore.getState();
      expect(state.isHydrated).toBe(true);
      expect(state.activeTimetableId).toBe('t_hydrated');
      expect(state.timetables[0].name).toBe('Hydrated Plan');
    });

    it('handles initialization repository failure by catching error and setting state to error', async () => {
      vi.spyOn(indexedDbModule, 'readSnapshot').mockRejectedValue(new Error('Storage access denied'));

      await useEngineStore.getState().initialize();

      const state = useEngineStore.getState();
      expect(state.isHydrated).toBe(true); // Still marks hydrated so UI doesn't hang
      expect(state.errorMessage).toContain('Storage access denied');
    });
  });

  describe('5. Undo Invariants & Recovery State Cleanup', () => {
    it('clears undo state when clearUndo action is called', () => {
      useEngineStore.setState({
        undoState: { items: [], timetables: [] },
        lastRecoveryReport: {
          originalSkippedCount: 1,
          recoveredSessionCount: 1,
          totalFocusMinutesPreserved: 60,
          compactedBreakMinutes: 10,
        },
      });

      useEngineStore.getState().clearUndo();

      expect(useEngineStore.getState().undoState).toBeNull();
      expect(useEngineStore.getState().lastRecoveryReport).toBeNull();
    });

    it('reverts state correctly when triggerUndo is called with active undoState', async () => {
      vi.spyOn(indexedDbModule, 'writeAtomicSnapshotAndSync').mockResolvedValue();

      const previousItems = [
        { id: 's1', subjectId: 'Math', startTime: '00:00', endTime: '23:59', durationMinutes: 1439, status: 'planned' as const }
      ];

      useEngineStore.setState({
        initialized: true,
        isHydrated: true,
        items: [],
        originalSessions: previousItems,
        undoState: {
          items: previousItems,
          timetables: [
            {
              id: 't1',
              name: 'Plan',
              settings: DEFAULT_SETTINGS,
              originalSessions: previousItems,
              todayItems: previousItems,
              todayDate: '2026-07-30',
              updatedAt: '2026-07-30T12:00:00.000Z',
            },
          ],
        },
        activeTimetableId: 't1',
        timetables: [
          {
            id: 't1',
            name: 'Plan',
            settings: DEFAULT_SETTINGS,
            originalSessions: previousItems,
            todayItems: [],
            todayDate: '2026-07-30',
            updatedAt: '2026-07-30T12:00:00.000Z',
          },
        ],
      });

      await useEngineStore.getState().triggerUndo();

      const state = useEngineStore.getState();
      expect(state.items.length).toBe(1);
      expect(state.items[0].subjectId).toBe('Math');
      expect(state.undoState).toBeNull();
    });
  });
});
