import { shiftDay } from '../../practice/data';
import type { Family } from '../../practice/family';

/* What chapters point at by id: the `of` of a TargetName. */

export const yesterday = (f: Family): string => shiftDay(f.today, -1);
export const tomorrow = (f: Family): string => shiftDay(f.today, 1);

/** The member's own weight goal, from the readings chapter's scenario. */
export const weightGoal = ({ store, types }: Family): string =>
  store.data.goals.find((g) => g.user_id === store.meId && g.category_id === types.weight)!.id;

/** The goal the member made last: in the chapter, once they have made one. */
export const newestGoal = ({ store }: Family): string => store.data.goals.filter((g) => g.user_id === store.meId).slice(-1)[0].id;
