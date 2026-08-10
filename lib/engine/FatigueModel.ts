import { ScheduleItem, isFreeTimeBlock, normalizeToTimelineBlock, assertExhaustive } from './types';
import { getCognitiveLoad } from './optimizer';

export class FatigueModel {
  /**
   * Estimates cognitive fatigue level throughout the schedule.
   * Fatigue is calculated on a scale of 0 to 100.
   * Returns an array of fatigue levels per schedule item and a total fatigue penalty.
   */
  static analyzeFatigue(items: ScheduleItem[]): {
    fatigueLevels: number[];
    fatigueRiskPenalty: number;
    explanations: string[];
  } {
    let fatigue = 0;
    const fatigueLevels: number[] = [];
    let fatigueRiskPenalty = 0;
    const explanations: string[] = [];

    let consecutiveHeavyCount = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (isFreeTimeBlock(item)) {
        const recovery = item.durationMinutes * 1.0;
        fatigue = Math.max(0, fatigue - recovery);
        consecutiveHeavyCount = 0;
        explanations.push(`[Fatigue] Recovered ${recovery.toFixed(0)} fatigue points during ${item.durationMinutes} min free time.`);
        fatigueLevels.push(fatigue);
        continue;
      }

      const block = normalizeToTimelineBlock(item);

      switch (block.type) {
        case 'break': {
          const recovery = block.durationMinutes * 1.5;
          fatigue = Math.max(0, fatigue - recovery);
          consecutiveHeavyCount = 0;
          explanations.push(`[Fatigue] Recovered ${recovery.toFixed(0)} fatigue points during ${block.durationMinutes} min break.`);
          break;
        }

        case 'fixed':
        case 'meeting':
        case 'travel':
        case 'custom': {
          const recovery = block.durationMinutes * 0.5;
          fatigue = Math.max(0, fatigue - recovery);
          consecutiveHeavyCount = 0;
          explanations.push(`[Fatigue] Moderate activity "${block.title}" maintained fatigue state.`);
          break;
        }

        case 'study':
        case 'exam': {
          const load = getCognitiveLoad(block);
          let fatigueIncrease = 20; // Default Medium

          if (load === 'heavy') {
            fatigueIncrease = 35;
            consecutiveHeavyCount++;
            if (consecutiveHeavyCount >= 3) {
              fatigueIncrease += 15; // Extra penalty for no recovery
              explanations.push(`[Fatigue] Increased fatigue warning: Consecutive heavy session "${block.title}" without recovery.`);
            }
          } else if (load === 'light') {
            fatigueIncrease = 5;
            consecutiveHeavyCount = 0; // Cooldown
          } else {
            consecutiveHeavyCount = 0;
          }

          fatigue = Math.min(100, fatigue + fatigueIncrease);
          explanations.push(`[Fatigue] Session "${block.title}" (${load} load) increased fatigue by ${fatigueIncrease} to ${fatigue.toFixed(0)}.`);

          const threshold = 60;
          if (fatigue > threshold) {
            const overage = fatigue - threshold;
            const penalty = overage * block.durationMinutes * 0.5;
            fatigueRiskPenalty += penalty;
          }
          break;
        }

        default:
          assertExhaustive(block);
      }

      fatigueLevels.push(fatigue);
    }

    return {
      fatigueLevels,
      fatigueRiskPenalty,
      explanations,
    };
  }
}
