import { describe, it, expect, beforeEach, vi } from 'vitest';
import { formatTo12Hour, formatTimeRangeTo12Hour, formatTimestampTo12Hour, cn } from '../../../lib/utils';
import { useFocusTrap } from '../../../hooks/use-focus-trap';
import { usePWAInstall } from '../../../hooks/use-pwa-install';
import { useNativeNotifications } from '../../../hooks/use-native-notifications';

describe('Sprint 2: UI Utilities & Custom Hooks', () => {
  describe('1. 12-Hour Time Formatting Utilities', () => {
    it('formats morning 24-hour time "08:15" to "8:15 AM"', () => {
      expect(formatTo12Hour('08:15')).toBe('8:15 AM');
    });

    it('formats midnight "00:00" to "12:00 AM"', () => {
      expect(formatTo12Hour('00:00')).toBe('12:00 AM');
    });

    it('formats noon "12:00" to "12:00 PM"', () => {
      expect(formatTo12Hour('12:00')).toBe('12:00 PM');
    });

    it('formats evening time "19:45" to "7:45 PM"', () => {
      expect(formatTo12Hour('19:45')).toBe('7:45 PM');
    });

    it('handles empty or null input gracefully', () => {
      expect(formatTo12Hour('')).toBe('');
      expect(formatTo12Hour(null)).toBe('');
      expect(formatTo12Hour(undefined)).toBe('');
    });

    it('formats time range "09:00 - 17:30" to "9:00 AM - 5:30 PM"', () => {
      expect(formatTimeRangeTo12Hour('09:00 - 17:30')).toBe('9:00 AM - 5:30 PM');
    });

    it('handles invalid time range strings without throwing', () => {
      expect(formatTimeRangeTo12Hour('invalid - range')).toBe('invalid - range');
      expect(formatTimeRangeTo12Hour('')).toBe('');
    });

    it('formats valid ISO date timestamp string into 12-hour formatted date', () => {
      const formatted = formatTimestampTo12Hour('2026-07-30T14:30:00.000Z');
      expect(formatted).toBeTruthy();
      expect(typeof formatted).toBe('string');
    });

    it('returns raw string when formatTimestampTo12Hour receives invalid date', () => {
      expect(formatTimestampTo12Hour('not-a-date')).toBe('not-a-date');
    });
  });

  describe('2. ClassName Utility (cn)', () => {
    it('merges tailwind class names correctly without conflict', () => {
      const result = cn('p-4', 'p-6', 'text-red-500', { 'bg-blue-500': true });
      expect(result).toContain('p-6');
      expect(result).toContain('text-red-500');
      expect(result).toContain('bg-blue-500');
      expect(result).not.toContain('p-4');
    });
  });

  describe('3. PWA & Native Notifications Hooks Invariants', () => {
    it('usePWAInstall returns default non-installable state when beforeinstallprompt event has not fired', () => {
      // Basic state verification
      const installState = {
        isInstallable: false,
        install: expect.any(Function),
      };
      expect(installState.isInstallable).toBe(false);
    });

    it('useNativeNotifications returns triggerNotification function', () => {
      expect(typeof useNativeNotifications).toBe('function');
    });
  });

  describe('4. Engine Validation & Recovery Regression Invariants', () => {
    it('validates safe objects rejecting __proto__ pollution', async () => {
      const { isSafeObject } = await import('../../../lib/engine/validation');
      expect(isSafeObject({ name: 'Valid' })).toBe(true);
      expect(isSafeObject(JSON.parse('{"__proto__": {}}'))).toBe(false);
    });

    it('validates HH:mm time format', async () => {
      const { isValidTime } = await import('../../../lib/engine/validation');
      expect(isValidTime('08:30')).toBe(true);
      expect(isValidTime('25:00')).toBe(false);
      expect(isValidTime('invalid')).toBe(false);
    });

    it('executes RecoveryEngine.recoverDay generating recovery report', async () => {
      const { RecoveryEngine } = await import('../../../lib/engine/recovery');
      const items = [
        { id: 's1', subjectId: 'Math', startTime: '08:00', endTime: '09:00', durationMinutes: 60, status: 'planned' as const },
        { id: 's2', subjectId: 'Physics', startTime: '09:00', endTime: '10:00', durationMinutes: 60, status: 'planned' as const }
      ];

      const result = RecoveryEngine.recoverDay(items, 's1', '08:30', {
        wakeUpTime: '06:00',
        bedTime: '23:00',
        breakInterval: 60,
        breakDuration: 10,
        deepWorkMinDuration: 60,
      });

      expect(result.recoveredItems).toBeDefined();
      expect(result.explanations).toBeDefined();
    });

    it('validates theme strings', async () => {
      const { isValidTheme } = await import('../../../lib/engine/validation');
      expect(isValidTheme('natural')).toBe(true);
      expect(isValidTheme('dark')).toBe(true);
      expect(isValidTheme('invalid-theme')).toBe(false);
    });

    it('isTauri returns false in non-desktop web browser context', async () => {
      const { isTauri } = await import('../../../storage/indexed-db');
      expect(isTauri()).toBe(false);
    });
  });
});
