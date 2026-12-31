/*
 * Which chapters a member finished, kept on this device. Not through utils/dismissals.ts: chapters
 * are finished in practice, where that remembers nothing past the end of it. `memberId` is the real
 * member's (usePractice().visitor in practice).
 */
const key = (memberId: string) => `goals.tour.finished.${memberId}`;

export function readFinished(memberId: string): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key(memberId)) ?? '[]');
    return Array.isArray(kept) ? kept.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function markFinished(memberId: string, chapter: string): void {
  try {
    localStorage.setItem(key(memberId), JSON.stringify([...new Set([...readFinished(memberId), chapter])]));
  } catch {
    // No tick then: storage is blocked or full
  }
}
