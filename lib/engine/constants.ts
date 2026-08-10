export const DEFAULT_DEEP_WORK_MIN_DURATION = 60; // minutes
export const DEFAULT_BREAK_INTERVAL = 60; // minutes
export const DEFAULT_BREAK_DURATION = 10; // minutes
export const LATE_START_TOLERANCE = 5; // minutes, start adjusting if more than this
export const MIN_SESSION_DURATION = 15; // minutes, never compress below this unless deep work

// Subject Priority Engine Constants
export const PRIORITY_WEIGHTS = {
  HIGHEST: 100,
  HIGH: 75,
  MEDIUM: 50,
  LOW: 25,
} as const;

export type PriorityLevel = 'highest' | 'high' | 'medium' | 'low';

// Cognitive Load Model Constants
export type CognitiveLoadLevel = 'heavy' | 'medium' | 'light';
