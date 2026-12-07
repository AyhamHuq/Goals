import { fmtValue } from './frequency';

// Units next to a number: "1 lecture", "12 lectures". Same rules as the server's notification
// composer (server/src/services/notifications/composer.ts), so a push and the app read alike.

// Units that read the same in the singular and the plural (or are abbreviations)
const INVARIANT_UNITS = new Set([
  'juz', 'hizb', 'rakat', 'rakah', 'km', 'kg', 'lb', 'lbs', 'mi', 'min', 'mins', 'hr', 'hrs', 'oz', 'ml', 'cal', 'kcal',
  'reps', 'x', 'sq', 'g', 'm', 'l', 'cm', 'mm',
]);

/** The unit as it reads next to `n`: "1 page", "12 pages", "0.5 pages". */
export function unitFor(n: number, unit: string): string {
  const u = unit.trim();
  if (!/^[A-Za-z][A-Za-z -]*$/.test(u) || INVARIANT_UNITS.has(u.toLowerCase()) || u.length <= 2) return u;
  const lower = u.toLowerCase();
  const isPlural = lower.endsWith('s') && !lower.endsWith('ss');
  if (Math.abs(Math.round(n * 10) / 10) === 1) return isPlural ? u.slice(0, -1) : u;
  if (isPlural) return u;
  if (/(ch|sh|x|ss|z)$/i.test(u)) return `${u}es`;
  return `${u}s`;
}

/** "12 pages", "1 page", "0.4 lbs". */
export function amountText(n: number, unit: string): string {
  return `${fmtValue(n)} ${unitFor(n, unit)}`;
}
