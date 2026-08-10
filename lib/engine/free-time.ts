export class FreeTimePolicy {
  static getSuggestionForFreeTime(durationMinutes: number): string {
    if (durationMinutes < 15) return 'Quick rest';
    if (durationMinutes < 30) return 'Read a book or take a walk';
    if (durationMinutes < 60) return 'Watch an episode or relax';
    return 'Deep rest or hobby time';
  }
}
