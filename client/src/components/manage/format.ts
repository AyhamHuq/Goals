/** 0-23 as "8 PM", "12 PM", "12 AM". */
export function formatHour(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const suffix = h < 12 ? 'AM' : 'PM';
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve} ${suffix}`;
}

/** "3 days", "1 day". */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** The part of the day each row of the "when people log" grid stands for. */
export const BUCKET_LABELS = {
  morning: '5–9 AM',
  midday: '9 AM–5 PM',
  evening: '5–9 PM',
  late: 'After 9 PM',
} as const;

export const BUCKET_PHRASES = {
  morning: 'early morning',
  midday: 'during the day',
  evening: 'in the evening',
  late: 'late at night',
} as const;

/** The CSS a stat's trend line is coloured with. */
export function trendColor(good: boolean | null): string {
  if (good === null) return '#6A645B';
  return good ? '#1F7A4D' : '#9A5B00';
}

/** "+18%" / "-4%" / "No change" for a percentage change, or null when there is nothing to compare. */
export function changeText(changePct: number | null, against: string | null): string | null {
  if (changePct === null || against === null) return null;
  if (changePct === 0) return `Same as ${against}`;
  return `${changePct > 0 ? '+' : '−'}${Math.abs(changePct)}% vs ${against}`;
}

/** How a member signs in: "Email", "Google", both, or that nobody has claimed the profile yet. */
export function signInLabel(member: { claimed: boolean; sign_in: string[] }): string {
  if (!member.claimed) return 'Not claimed yet';
  const names = member.sign_in.map((s) => (s === 'google' ? 'Google' : s === 'email' ? 'Email' : s));
  return names.length > 0 ? names.join(' and ') : 'Signed in';
}
