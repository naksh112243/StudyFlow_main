# Scheduling Engine Architecture

## Overview

The StudyFlow Scheduling Engine is a deterministic, offline-first scheduling library designed for student routine management. It calculates time slots, evaluates recurrence rules, enforces bedtime boundaries, and performs explicit deterministic schedule adjustments when requested by the user.

---

## Core Principles

1. **Deterministic Schedule Derivation**: Given a set of subject definitions, user settings, and today's date, the engine calculates exact, non-overlapping study blocks.
2. **Bedtime Boundary Invariant**: No study session or break is ever scheduled to start at or cross beyond the user's configured sleep time (`bedTime`).
3. **Continuous Time Offsets**: All internal time calculations use minute offsets relative to midnight, correctly supporting multi-day transitions and standard time formats (`HH:mm`).
4. **Explicit Schedule Adjustment**: "StudyFlow never changes the user's timetable unless the user explicitly asks it to." When the user clicks "Adjust Schedule", `adjuster.ts` deterministically recalculates remaining uncompleted sessions starting from the current time.

---

## Key Modules

### 1. `time.ts` (Time Offset & Formatting Engine)
- `timeToMinutes(time: string): number` – Converts `HH:mm` into minute offset from 00:00.
- `minutesToTime(minutes: number): string` – Formats total minutes back into standard `HH:mm`.
- `formatRemainingTime(remainingSecs: number): string` – Converts remaining seconds into human-readable countdowns (`MM:SS` or `HH:MM:SS`).
- `normalizeTimeline(items: ScheduleItem[])` – Ensures sequential items do not overlap and fit within wake and bedtime limits.

### 2. `recurrence.ts` (Recurrence Rule Evaluator)
Evaluates `RecurrenceRule` definitions across frequencies:
- `once`
- `daily` (with `interval` support, e.g. every 2 days)
- `weekly` (with `daysOfWeek` array matching `0` = Sunday through `6` = Saturday)
- `weekdays` (Monday through Friday)
- `monthly`
- `custom_days` / `custom_weeks`

### 3. `adjuster.ts` (Deterministic Adjustment Engine)
When the user explicitly requests an adjustment:
- `adjustTodaySchedule`: Shifts uncompleted, unskipped study sessions to start from current time, preserving FixedBlock locations, original session order, and bedtime boundaries.

### 4. `validation.ts` (Schedule & Snapshot Integrity Validator)
- `validateSchedule`: Validates schedule item ordering, positive durations, and bedtime constraints.
- `validateTimetable`: Validates settings, themes (`light`, `dark`, `natural`), and timezones.
- `validateSnapshot`: Ensures database snapshots maintain required fields, non-empty active timetable references, and integrity.
- `enforceBedTimeInvariant`: Truncates or omits any sessions crossing bedtime limits.

---

## Performance Profile

- **Occurrence Generation**: Generates 100+ recurring sessions in < 5ms.
- **Timeline Normalization**: Normalizes complex 50-item daily schedules in < 2ms.
- **Zero Allocations Loop**: Pure functional transformations without global state mutations.

