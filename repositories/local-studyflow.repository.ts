import { readSnapshot, writeSnapshot, writeAtomicSnapshotAndSync, readBackups, writeBackup, deleteBackup } from '@/storage/indexed-db';
import { DEFAULT_SETTINGS, StudyFlowSnapshot, TimetableData, LocalBackup, SyncOperation } from '@/storage/types';
import { normalizeToTimelineBlock, FixedBlock, StudySessionBlock } from '@/lib/engine';

export class LocalStudyFlowRepository {
  async getSnapshot(): Promise<StudyFlowSnapshot> {
    const snapshot = await readSnapshot();

    if (snapshot) {
      if (!snapshot.timetables || !snapshot.activeTimetableId) {
        const snapshotObj = snapshot as unknown as Record<string, unknown>;
        const legacySettings = (snapshotObj.settings as typeof DEFAULT_SETTINGS) || DEFAULT_SETTINGS;
        const legacySessions = (snapshotObj.originalSessions as TimetableData['originalSessions']) || [];
        const legacyTodayItems = (snapshotObj.todayItems as TimetableData['todayItems']) || [];
        const legacyTodayDate = (snapshotObj.todayDate as string | null) || null;

        const defaultTimetable: TimetableData = {
          id: 'default-timetable',
          name: 'Daily Timetable',
          settings: legacySettings,
          originalSessions: legacySessions.map(s => normalizeToTimelineBlock(s) as StudySessionBlock),
          fixedBlocks: [],
          isActive: true,
          todayItems: legacyTodayItems.map(item => ('isFreeTime' in item && (item as { isFreeTime?: boolean }).isFreeTime ? item : normalizeToTimelineBlock(item))),
          todayDate: legacyTodayDate,
          updatedAt: snapshot.updatedAt || new Date().toISOString(),
        };

        const migratedSnapshot: StudyFlowSnapshot = {
          id: 'default',
          activeTimetableId: 'default-timetable',
          timetables: [defaultTimetable],
          updatedAt: new Date().toISOString(),
        };

        await writeSnapshot(migratedSnapshot);
        return migratedSnapshot;
      }

      // Ensure all loaded timetables have normalized fields in memory
      const normalizedTimetables = snapshot.timetables.map((t) => {
        const isActive = t.isActive !== undefined ? t.isActive : (t.id === snapshot.activeTimetableId);
        const fixedBlocks = Array.isArray(t.fixedBlocks)
          ? t.fixedBlocks.map((f) => normalizeToTimelineBlock(f) as FixedBlock)
          : [];
        const originalSessions = Array.isArray(t.originalSessions)
          ? t.originalSessions.map((s) => normalizeToTimelineBlock(s) as StudySessionBlock)
          : [];
        const todayItems = Array.isArray(t.todayItems)
          ? t.todayItems.map((item) => ('isFreeTime' in item && (item as { isFreeTime?: boolean }).isFreeTime ? item : normalizeToTimelineBlock(item)))
          : [];

        return {
          ...t,
          isActive,
          fixedBlocks,
          originalSessions,
          todayItems,
        };
      });

      return {
        ...snapshot,
        timetables: normalizedTimetables,
      };
    }

    const defaultTimetable: TimetableData = {
      id: 'default-timetable',
      name: 'Daily Timetable',
      settings: DEFAULT_SETTINGS,
      originalSessions: [],
      fixedBlocks: [],
      isActive: true,
      todayItems: [],
      todayDate: null,
      updatedAt: new Date().toISOString(),
    };

    return {
      id: 'default',
      activeTimetableId: 'default-timetable',
      timetables: [defaultTimetable],
      updatedAt: new Date().toISOString(),
    };
  }

  async saveSnapshot(snapshot: Omit<StudyFlowSnapshot, 'id' | 'updatedAt'>, syncOp?: SyncOperation): Promise<StudyFlowSnapshot> {
    const nextSnapshot: StudyFlowSnapshot = {
      ...snapshot,
      id: 'default',
      updatedAt: new Date().toISOString(),
    };

    await writeAtomicSnapshotAndSync(nextSnapshot, syncOp);
    return nextSnapshot;
  }

  async getBackups(): Promise<LocalBackup[]> {
    return readBackups();
  }

  async saveBackup(backup: LocalBackup): Promise<void> {
    await writeBackup(backup);
    try {
      const backups = await readBackups();
      if (backups.length > 10) {
        const toDelete = backups.slice(10);
        for (const oldBackup of toDelete) {
          await deleteBackup(oldBackup.id);
        }
      }
    } catch {
      // Ignore cleanup errors during backup write
    }
  }

  async deleteBackup(backupId: string): Promise<void> {
    await deleteBackup(backupId);
  }
}
