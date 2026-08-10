# StudyFlow Scheduling Engine Architecture

## Overview & Core Philosophy

The StudyFlow scheduling engine operates on `TimelineBlock[]` as its native, strongly-typed internal scheduling representation.

```
System Boundary (Storage / Hydration / Import / Legacy Snapshots)
                       │
                       ▼
          normalizeToTimelineBlock() [Single Normalization Boundary]
                       │
                       ▼
               TimelineBlock[]
                       │
                       ▼
┌─────────────────────────────────────────────────────────────┐
│                   Native Scheduling Engine                  │
├───────────────────────┬─────────────────────────────────────┤
│ TimelineAnalyzer      │ QualityEvaluator                    │
│ FatigueModel          │ OptimizationEngine                  │
│ DistributionAnalyzer  │ RecoveryEngine                      │
│ RecurrenceEngine      │ ReplanningPolicy & BreakPolicy      │
└───────────────────────┴─────────────────────────────────────┘
                       │
                       ▼
                  View State
          deriveAppState() / UI Components
```

## Normalization Boundary

Normalization is performed **exactly once** when data crosses the system boundary:
1. **Repository Hydration**: When loading snapshot data from IndexedDB via `LocalStudyFlowRepository.getSnapshot()`.
2. **Import & Migration**: When parsing exported JSON payloads via `validateAndParseImport()`.
3. **Timetable Creation**: When initializing original study sessions via `buildOriginalTimetable()`.

### Why "Normalize Once"?
Performing normalization at the system boundary guarantees that all internal engine algorithms (`TimelineAnalyzer`, `FatigueModel`, `QualityEvaluator`, `RecoveryEngine`, etc.) consume clean, strongly-typed `TimelineBlock[]` directly without:
- Unnecessary object allocations inside tight loop passes.
- Repeated string checks or defensive property assertions.
- Risk of unhandled legacy object shapes deep inside scheduling passes.

## Discriminated Union & Type Safety

All timeline items in the engine implement `TimelineBlock` (or `FreeTimeBlock` for unscheduled idle gaps):

- `StudySessionBlock` (`type: 'study'`)
- `FixedBlock` (`type: 'fixed'`)
- `BreakBlock` (`type: 'break'`)
- `ExamBlock` (`type: 'exam'`)
- `MeetingBlock` (`type: 'meeting'`)
- `TravelBlock` (`type: 'travel'`)
- `CustomBlock` (`type: 'custom'`)

All block operations use `switch (block.type)` with `assertExhaustive(block)` or type guards (`isStudyBlock`, `isFixedBlock`, `isBreakBlock`, `isExamBlock`, `isMeetingBlock`, `isTravelBlock`, `isCustomBlock`, `isFreeTimeBlock`).

## Scheduling Pipeline

The engine executes a deterministically ordered, pure pipeline for schedule generation and replanning:

1. **Fixed Block Insertion**: Fixed commitments (classes, meals, fixed routines) are locked onto the daily timeline.
2. **Gap Identification**: Free time slots between fixed commitments and sleep/wake boundaries are identified.
3. **Session Allocation**: Study sessions are placed into available slots based on priority weights, cognitive load limits, and subject distribution balance.
4. **Break Insertion**: Replanning/Break policies automatically inject rest breaks following deep work or heavy cognitive load sessions.
5. **Quality & Fatigue Evaluation**: `QualityEvaluator` and `FatigueModel` compute a composite quality score (0-100) and flag fatigue risks or sleep boundary violations.

## Repository Boundary & Offline Reliability

Storage operations follow a single-writer offline-first model:
- **IndexedDB Key-Value Store**: Persists snapshots and rolling backups asynchronously using `idb-keyval` abstraction.
- **Atomic Operations**: Snapshot writes incorporate backup retention policies (capping backups at 10 rolling entries).
- **Graceful Fallbacks**: If IndexedDB fails (e.g., restricted browser environment or SSR test runner), the repository safely degrades to in-memory fallback without throwing untrapped exceptions.

## Store Boundary & State Management

State orchestration is driven by Zustand with shallow selector subscriptions (`useShallow`):
- **Hydration Guard**: Operations modifying timetables or sessions are blocked until `isHydrated` is `true`.
- **Atomic Undo/Redo**: Mutating actions capture an `undoState` snapshot prior to state application, allowing instant revert.
- **Sync Operations Queue**: Offline sync operations are recorded in an in-memory/persisted queue to guarantee deterministic order of replay.

## Rendering & View State Flow

- **Screen State Derivation**: `deriveAppState(items, isHydrated, currentTime)` computes the current visual screen state (`'empty'`, `'study'`, `'break'`, `'freetime'`, `'completed'`, `'error'`) without causing reactive side-effects.
- **Type-Guarded UI**: Components utilize `isStudyBlock`, `isFixedBlock`, `isBreakBlock`, and `isFreeTimeBlock` guards for clean rendering branching.

## Adding New TimelineBlock Variants

To add a new block type (e.g., `MedicalBlock`):
1. **Define Interface**: Extend `BaseTimelineBlock` in `lib/engine/types.ts` with `type: 'medical'`.
2. **Union & Guard**: Add the new interface to `TimelineBlock` union and export `isMedicalBlock(item: unknown): item is MedicalBlock`.
3. **Exhaustive Check**: TypeScript will enforce adding a `case 'medical':` handler across `TimelineAnalyzer`, `FatigueModel`, `DistributionAnalyzer`, `QualityEvaluator`, and `view-state`.
4. **Boundary Normalization**: Update `normalizeToTimelineBlock` to map incoming external items with `type: 'medical'`.

