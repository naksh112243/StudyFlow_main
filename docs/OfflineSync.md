# Offline Synchronization Architecture

## Overview

StudyFlow is designed strictly as an **offline-first application**. It operates entirely locally without requiring internet access, remote authentication, or external cloud servers. All user actions take effect immediately on local IndexedDB storage.

---

## Key Guarantees

1. **Instant Application Startup Offline**: The app loads assets directly from local Cache Storage / Service Worker PWA bundle and initializes state from IndexedDB in < 50ms.
2. **Crash & Reload Resilience**: Local state is saved atomically on every schedule adjustment, completion, or configuration change.
3. **Queued Sync Operations**: In environments with local sync targets, operations are stored in `syncQueue` and processed sequentially.

---

## Sync Queue Execution Lifecycle

```
[ User Action ] ---> [ Atomic Write (Snapshot + SyncOp) ] ---> [ Local IndexedDB ]
                                                                       |
                                                                       v
                                                           [ Sync Queue Worker ]
                                                                       |
                                                  +--------------------+--------------------+
                                                  |                                         |
                                          (Online / Ready)                          (Offline / Error)
                                                  |                                         |
                                                  v                                         v
                                         [ Process Sync Op ]                       [ Increment Retry ]
                                                  |                                         |
                                                  v                                         v
                                         [ Delete Sync Op ]                       [ Schedule Exponential ]
                                                                                  [ Backoff Retry      ]
```

### Queue Operational Model

- **Queue Schema**:
  - `id`: Unique operation UUID
  - `type`: Operation payload type
  - `payload`: Serialized state data
  - `attempts`: Retry counter
  - `createdAt`: ISO 8601 timestamp
  - `lastError`: Error summary if failed
  - `nextAttemptAt`: ISO timestamp for backoff retry

- **Exponential Backoff**:
  - Retry 1: +5 seconds
  - Retry 2: +30 seconds
  - Retry 3: +2 minutes
  - Max retries: 5 attempts before marking paused for user review.

---

## Data Loss Prevention Invariants

- **Hydration Guard**: The Zustand store blocks all write operations until `isHydrated` is confirmed `true`, preventing default state from overwriting existing stored user timetables during initialization.
- **Atomic Double-Write**: Schedule updates and sync operations write within a single atomic IndexedDB transaction.
