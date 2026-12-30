import { useRef, useState } from 'react';
import { format } from 'date-fns';
import type { CreateGoalInput } from '../../api/goals';
import { useCategories, useProposeGoalType } from '../../hooks/useCategories';
import { useUserContext } from '../../context/UserContext';
import {
  ResolvedSuggestion,
  matchBreakdown,
  resolveSuggestion,
  smallerGoalDates,
  suggestedGoal,
} from '../../constants/goalBreakdowns';
import { errorMessage } from '../../utils/apiError';
import type { SuggestionNumbers } from './SuggestionCard';

/** A smaller goal the person filled in through "Add your own". */
export interface OwnGoal {
  key: string;
  name: string;
  typeName: string;
  icon: string | null;
  payload: CreateGoalInput;
  /** Its type or unit is waiting for an admin */
  waiting: boolean;
  checked: boolean;
}

const asText = (n: number | null | undefined) => (n == null ? '' : String(n));

const startingValues = ({ suggestion, amount }: ResolvedSuggestion): SuggestionNumbers => ({
  amount: asText(amount),
  from: '',
  to: asText(suggestion.to),
});

/** The smaller goals being chosen for a big goal, and turning them into what is sent. */
export function useSmallerGoals(userId: string, title: string, targetDate: string) {
  const { selectedUser } = useUserContext();
  const isAdmin = selectedUser?.role === 'admin';
  const { data: categories = [], isLoading: loading } = useCategories(selectedUser?.group_id);
  const proposeType = useProposeGoalType();

  const today = format(new Date(), 'yyyy-MM-dd');
  // A by-when date that has passed gives nothing to run to
  const byWhen = targetDate >= today ? targetDate : null;
  const dates = smallerGoalDates(today, byWhen);
  const breakdown = matchBreakdown(title);

  const [edits, setEdits] = useState<Record<string, Partial<SuggestionNumbers>>>({});
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [own, setOwn] = useState<OwnGoal[]>([]);
  const [adding, setAdding] = useState(false);
  // Types the server already accepted, so a retry does not propose one twice (that would be a 409)
  const proposed = useRef(new Map<string, string>());

  const rows = (breakdown?.suggestions ?? []).map((suggestion) => {
    const resolved = resolveSuggestion(suggestion, categories);
    return {
      resolved,
      checked: ticks[suggestion.key] ?? suggestion.checked,
      values: { ...startingValues(resolved), ...edits[suggestion.key] },
      error: errors[suggestion.key],
    };
  });
  const picked = rows.filter((r) => r.checked);
  const pickedOwn = own.filter((g) => g.checked);

  const newTypes = isAdmin
    ? []
    : [
        ...new Set([
          ...picked.filter((r) => r.resolved.categoryId === null).map((r) => r.resolved.typeName),
          ...pickedOwn.filter((g) => g.waiting).map((g) => g.typeName),
        ]),
      ];

  const toggle = (key: string) => {
    setOwn((list) => list.map((g) => (g.key === key ? { ...g, checked: !g.checked } : g)));
    const row = rows.find((r) => r.resolved.suggestion.key === key);
    if (row) setTicks((t) => ({ ...t, [key]: !row.checked }));
  };
  const change = (key: string, patch: Partial<SuggestionNumbers>) => {
    setEdits((e) => ({ ...e, [key]: { ...e[key], ...patch } }));
    setErrors(({ [key]: _fixed, ...rest }) => rest);
  };
  const addOwn = (payload: CreateGoalInput, typeName: string, icon: string | null, waiting: boolean) =>
    setOwn((list) => [
      ...list,
      {
        key: `own-${list.length}`,
        name: payload.title || typeName,
        typeName,
        icon,
        payload,
        waiting,
        checked: true,
      },
    ]);

  /**
   * The ticked goals, ready to send, after proposing any new types; null when a number is missing
   * (the card says so), or the message to show when a type cannot be proposed.
   */
  const build = async (): Promise<{ goals: { key: string; goal: CreateGoalInput }[] } | { error: string } | null> => {
    const filled = picked.map((row) => ({ row, goal: suggestedGoal(row.resolved, row.values, dates) }));
    const missing = filled.filter((f) => !f.goal);
    setErrors(
      Object.fromEntries(missing.map((f) => [f.row.resolved.suggestion.key, 'Fill in the numbers, or untick this one.'])),
    );
    if (missing.length > 0) return null;

    const goals: { key: string; goal: CreateGoalInput }[] = [];
    for (const { row, goal } of filled) {
      const { suggestion, typeName, unit } = row.resolved;
      let categoryId = row.resolved.categoryId ?? proposed.current.get(typeName);
      if (!categoryId) {
        try {
          const res = await proposeType.mutateAsync({
            name: typeName,
            icon: suggestion.icon,
            goal_type: suggestion.goalType,
            units: [{ name: unit }],
          });
          categoryId = res.category.id;
          proposed.current.set(typeName, categoryId);
        } catch (err) {
          return { error: `${typeName}: ${errorMessage(err, 'could not add this type')}. Untick it to go on.` };
        }
      }
      goals.push({
        key: suggestion.key,
        goal: { ...goal!, user_id: userId, category_id: categoryId, goal_type: suggestion.goalType },
      });
    }
    return { goals: [...goals, ...pickedOwn.map((g) => ({ key: g.key, goal: g.payload }))] };
  };

  return {
    loading,
    breakdown,
    rows,
    own,
    dates,
    newTypes,
    count: picked.length + pickedOwn.length,
    adding,
    setAdding,
    toggle,
    change,
    addOwn,
    build,
  };
}

export type SmallerGoals = ReturnType<typeof useSmallerGoals>;
