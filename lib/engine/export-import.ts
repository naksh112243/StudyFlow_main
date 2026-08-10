import { StudyFlowSnapshot, TimetableData, DEFAULT_SETTINGS } from '@/storage/types';
import { validateSnapshot, isSafeObject } from './validation';
import { addMinutes, getDuration } from './time';

export interface ExportMetadata {
  app: string;
  appVersion: string;
  schemaVersion: number;
  exportTimestamp: string;
}

export interface ExportPayload {
  metadata: ExportMetadata;
  data: Omit<StudyFlowSnapshot, 'id'> & { id?: 'default' };
}

const CURRENT_SCHEMA_VERSION = 1;
const CURRENT_APP_VERSION = '1.0.0';

/**
 * Normalizes an individual session, ensuring id, status, duration, and end times are present and consistent.
 */
function normalizeSession(s: unknown): Record<string, unknown> {
  if (!isSafeObject(s)) return typeof s === 'object' && s !== null ? (s as Record<string, unknown>) : {};

  const session = { ...(s as Record<string, unknown>) };

  if (!session.id) {
    session.id = crypto.randomUUID();
  }

  if (session.startTime && typeof session.startTime === 'string') {
    if (!session.endTime && typeof session.durationMinutes === 'number') {
      session.endTime = addMinutes(session.startTime, session.durationMinutes);
    } else if (session.endTime && typeof session.endTime === 'string' && (typeof session.durationMinutes !== 'number' || session.durationMinutes <= 0)) {
      session.durationMinutes = getDuration(session.startTime, session.endTime);
    }
  }

  if (!session.status) {
    session.status = 'planned';
  }

  if (session.minimumDailyMinutes === undefined || session.minimumDailyMinutes === null) {
    session.minimumDailyMinutes = 30;
  }

  if (session.maximumDailyMinutes === undefined || session.maximumDailyMinutes === null) {
    session.maximumDailyMinutes = 60;
  }

  if (session.canAdjust === undefined) {
    session.canAdjust = true;
  }

  return session;
}

/**
 * Normalizes a today item (session, break, or free time block), ensuring id, duration, and end times are consistent.
 */
function normalizeTodayItem(item: unknown): Record<string, unknown> {
  if (!isSafeObject(item)) return typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {};

  const normalized = { ...(item as Record<string, unknown>) };

  if (!normalized.id) {
    normalized.id = crypto.randomUUID();
  }

  if (normalized.startTime && typeof normalized.startTime === 'string') {
    if (!normalized.endTime && typeof normalized.durationMinutes === 'number') {
      normalized.endTime = addMinutes(normalized.startTime, normalized.durationMinutes);
    } else if (normalized.endTime && typeof normalized.endTime === 'string' && (typeof normalized.durationMinutes !== 'number' || normalized.durationMinutes <= 0)) {
      normalized.durationMinutes = getDuration(normalized.startTime, normalized.endTime);
    }
  }

  if (!('isBreak' in normalized) && !('isFreeTime' in normalized) && !normalized.status) {
    normalized.status = 'planned';
  }

  return normalized;
}

/**
 * Serializes a StudyFlowSnapshot into an exported JSON string.
 * Automatically normalizes all sessions and todayItems before exporting to guarantee a canonical payload.
 */
export function serializeExport(snapshot: StudyFlowSnapshot): string {
  const sanitizedTimetables = snapshot.timetables.map((t) => {
    const sanitizedOriginalSessions = Array.isArray(t.originalSessions)
      ? t.originalSessions.map(normalizeSession)
      : [];

    const sanitizedTodayItems = Array.isArray(t.todayItems)
      ? t.todayItems.map(normalizeTodayItem)
      : [];

    return {
      ...t,
      originalSessions: sanitizedOriginalSessions,
      todayItems: sanitizedTodayItems,
    };
  });

  const payload: ExportPayload = {
    metadata: {
      app: 'StudyFlow',
      appVersion: CURRENT_APP_VERSION,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportTimestamp: new Date().toISOString(),
    },
    data: {
      activeTimetableId: snapshot.activeTimetableId,
      timetables: sanitizedTimetables as TimetableData[],
      updatedAt: snapshot.updatedAt,
    },
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Rigorously validates an exported JSON string and returns the parsed snapshot or error message.
 * Supports legacy exports, missing fields, schema versioning, and auto-normalizes all structures.
 */
export function validateAndParseImport(jsonString: string): 
  { success: true; snapshot: StudyFlowSnapshot; metadata: ExportMetadata } | { success: false; error: string } {
  
  if (!jsonString || typeof jsonString !== 'string') {
    return { success: false, error: 'Empty or invalid import file.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err) {
    return { success: false, error: 'Malformed JSON payload. The file is corrupted or not a valid JSON.' };
  }

  if (!isSafeObject(parsed)) {
    return { success: false, error: 'Invalid file format. Import rejected.' };
  }

  // 1. Check for older legacy format directly containing snapshot data without export metadata envelope
  let metadata: ExportMetadata;
  let rawData: Record<string, unknown>;

  const parsedObj = parsed as Record<string, unknown>;
  if (parsedObj.metadata && parsedObj.data) {
    metadata = parsedObj.metadata as ExportMetadata;
    rawData = parsedObj.data as Record<string, unknown>;
  } else {
    // Generate synthetic metadata for legacy or raw snapshot imports
    metadata = {
      app: 'StudyFlow',
      appVersion: '0.1.0-legacy',
      schemaVersion: 1,
      exportTimestamp: new Date().toISOString(),
    };
    rawData = parsedObj;
  }

  // 2. Validate Metadata (if metadata was present in file)
  if (!isSafeObject(metadata)) {
    return { success: false, error: 'Missing export metadata structure.' };
  }

  if (metadata.app !== 'StudyFlow') {
    return { success: false, error: 'This file does not belong to the StudyFlow application.' };
  }

  const schemaVersion = metadata.schemaVersion;
  if (typeof schemaVersion !== 'number') {
    return { success: false, error: 'Metadata is missing a valid schema version.' };
  }

  if (schemaVersion > CURRENT_SCHEMA_VERSION) {
    return { 
      success: false, 
      error: `Unsupported future schema version (${schemaVersion}). Please update your StudyFlow application.` 
    };
  }

  // 3. Normalize rawData workspace payload
  if (!isSafeObject(rawData)) {
    return { success: false, error: 'Missing export data workspace payload.' };
  }

  const normalizedTimetables: Record<string, unknown>[] = [];
  if (Array.isArray(rawData.timetables)) {
    for (const t of rawData.timetables) {
      if (!isSafeObject(t)) continue;
      const tObj = t as Record<string, unknown>;

      const normalizedOriginalSessions = Array.isArray(tObj.originalSessions)
        ? tObj.originalSessions.map(normalizeSession)
        : [];

      const normalizedTodayItems = Array.isArray(tObj.todayItems)
        ? tObj.todayItems.map(normalizeTodayItem)
        : [];

      const settings = isSafeObject(tObj.settings)
        ? { ...DEFAULT_SETTINGS, ...(tObj.settings as Record<string, unknown>) }
        : { ...DEFAULT_SETTINGS };

      const timetableId = (tObj.id as string) || crypto.randomUUID();
      const isActive = tObj.isActive !== undefined ? Boolean(tObj.isActive) : (timetableId === (rawData.activeTimetableId || 'default-timetable'));

      const fixedBlocks = Array.isArray(tObj.fixedBlocks) ? tObj.fixedBlocks : [];

      normalizedTimetables.push({
        ...tObj,
        id: timetableId,
        name: (tObj.name as string) || 'Imported Timetable',
        settings,
        originalSessions: normalizedOriginalSessions,
        todayItems: normalizedTodayItems,
        fixedBlocks,
        isActive,
        todayDate: tObj.todayDate || null,
        updatedAt: tObj.updatedAt || new Date().toISOString(),
      });
    }
  }

  const activeTimetableId = rawData.activeTimetableId || (normalizedTimetables[0]?.id || 'default');

  // Ensure exactly one active timetable flag is set to true
  for (const t of normalizedTimetables) {
    t.isActive = (t.id === activeTimetableId);
  }

  const normalizedData = {
    ...rawData,
    activeTimetableId,
    timetables: normalizedTimetables,
    updatedAt: rawData.updatedAt || new Date().toISOString(),
  };

  // 4. Delegate Comprehensive Validation to the Core Validator
  const validationResult = validateSnapshot(normalizedData);
  if (!validationResult.valid) {
    return { 
      success: false, 
      error: validationResult.errors.join(' ') 
    };
  }

  const snapshot: StudyFlowSnapshot = {
    id: 'default',
    activeTimetableId: normalizedData.activeTimetableId,
    timetables: normalizedData.timetables as TimetableData[],
    updatedAt: normalizedData.updatedAt,
  };

  return {
    success: true,
    snapshot,
    metadata,
  };
}
