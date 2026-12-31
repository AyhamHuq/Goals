// What the member has already waved away: the Welcome back screen (keyed by the last log date it
// was dismissed for, so the next lapse shows it again) and the New month screen (keyed by month).
// Kept in localStorage; it can be empty or throw (private window, blocked site data), so every
// access is wrapped and the screens also remember the dismissal in memory. In the practice family
// they are kept only until it ends.
import { practiceMemory } from '../practice/practiceMode';

export const welcomeBackKey = (userId: string) => `goals.welcomeBack.dismissed.${userId}`;
export const newMonthKey = (userId: string) => `goals.newMonth.dismissed.${userId}`;

export function readDismissal(key: string): string | null {
  const practice = practiceMemory();
  if (practice) return practice.get(key) ?? null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeDismissal(key: string, value: string): void {
  const practice = practiceMemory();
  if (practice) {
    practice.set(key, value);
    return;
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered across visits; the screen stays dismissed for this one
  }
}
