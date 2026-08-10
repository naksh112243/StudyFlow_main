# Storage Layer Architecture

## Overview

StudyFlow implements a local-first, durable persistence layer backed by **IndexedDB** in browser environments and **Tauri SQLite** in native desktop environments. All state mutations are written atomically using transaction guarantees.

---

## Schema & Stores

IndexedDB database name: `studyflow` (Version 2)

### Object Stores

1. **`snapshots`**
   - Key: `id` (Primary snapshot ID: `'default'`)
   - Schema: `StudyFlowSnapshot` containing `activeTimetableId`, array of `timetables`, settings, and `updatedAt` timestamp.

2. **`syncQueue`**
   - Key: `id` (Sync operation UUID)
   - Schema: `SyncOperation` containing queue payload, creation timestamp, retry attempt counts, and last error logs.

3. **`backups`**
   - Key: `id` (Backup UUID)
   - Schema: `LocalBackup` containing snapshot copy, custom label/name, and creation timestamp.

---

## Transaction Safety & Atomic Writes

To prevent partial writes or corrupted state during application crashes or unexpected browser tab closes:
- **`writeAtomicSnapshotAndSync(snapshot, syncOp)`**: Executes inside a single `readwrite` transaction locking both `snapshots` and `syncQueue` stores simultaneously.
- **Fail-Safe Rollback**: If writing the snapshot or queue item fails, the transaction is immediately aborted, preserving previous valid state.

---

## Storage Size & Backup Pruning

To prevent unbounded storage growth:
- **Pruning Policy**: `LocalStudyFlowRepository` retains a maximum of 10 local backups.
- Upon saving a new backup, older backups exceeding the threshold of 10 are automatically deleted.
- Snapshot size remains optimized under 50KB for typical user timetables.

---

## Fallback & Recovery Mechanisms

- **Legacy Migration**: Automatically migrates pre-multi-timetable schema representations to the latest multi-timetable `StudyFlowSnapshot` format.
- **Corrupted State Fallback**: If IndexedDB fails to read or returns invalid JSON, the repository falls back gracefully to a default clean timetable structure.
