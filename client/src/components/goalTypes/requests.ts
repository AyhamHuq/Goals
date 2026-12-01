import type { CategoryUnit, GoalTypeRequests, TypeRequest, UnitRequest } from '../../types';
import { rateLabel } from '../../constants/unitConversions';

/** A proposal waiting for an admin: a whole new type, or a new unit on an approved type. */
export type RequestItem =
  | { key: string; kind: 'type'; req: TypeRequest }
  | { key: string; kind: 'unit'; req: UnitRequest };

/** Both kinds of request in one list, oldest first. */
export function mergeRequests(data: GoalTypeRequests | undefined): RequestItem[] {
  if (!data) return [];
  const items: RequestItem[] = [
    ...data.types.map((req): RequestItem => ({ key: `type:${req.id}`, kind: 'type', req })),
    ...data.units.map((req): RequestItem => ({ key: `unit:${req.id}`, kind: 'unit', req })),
  ];
  return items.sort((a, b) => a.req.created_at.localeCompare(b.req.created_at));
}

/** Where the phone review page for a request lives. */
export const reviewPath = (item: RequestItem) => `/members/types/${item.kind}/${item.req.id}`;

export const MEMBERS_TYPES_TAB = '/members?tab=types';

/** "New type" / "New unit on Quran". */
export function requestKindLabel(item: RequestItem): string {
  return item.kind === 'type' ? 'New type' : `New unit on ${item.req.category.name}`;
}

/** "Swimming" / "hizb". */
export function requestName(item: RequestItem): string {
  return item.req.name;
}

/** The rate of a proposed unit, as "1 hizb = 10 pages" (against the main unit), or null. */
export function unitRequestRate(req: UnitRequest): string | null {
  const main = req.category.units.find((u) => u.is_main) ?? req.category.units[0];
  if (!main) return null;
  const unit: CategoryUnit = {
    id: req.id,
    name: req.name,
    to_base: req.to_base,
    is_main: false,
    sort_order: 0,
  };
  return rateLabel(unit, main);
}

/** "2h ago", "3d ago", "just now". */
export function ago(iso: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/** The goals a request is holding up: "for “Swim 40 laps”", "for 3 goals", or nothing. */
export function forGoals(item: RequestItem): string {
  const goals = item.req.waiting_goals;
  if (goals.length === 0) return '';
  return goals.length === 1 ? `for “${goals[0].title || 'a goal'}”` : `for ${goals.length} goals`;
}

/** "Sara · for “Swim 40 laps” · 2h ago": who asked, for what, and when. */
export function requestMeta(item: RequestItem, now?: number): string {
  return [
    item.req.proposed_by?.display_name ?? 'Someone',
    forGoals(item),
    ago(item.req.created_at, now),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "pages, juz · 1 juz = 20 pages": a type's units and the rates between them and the main unit. */
export function unitsSummary(units: readonly CategoryUnit[]): string {
  const main = units.find((u) => u.is_main) ?? units[0];
  const names = units.map((u) => u.name).join(', ');
  if (!main) return names;
  const rates = units
    .filter((u) => u !== main)
    .map((u) => rateLabel(main, u))
    .filter((label): label is string => label !== null);
  return rates.length ? `${names} · ${rates.join('; ')}` : names;
}
