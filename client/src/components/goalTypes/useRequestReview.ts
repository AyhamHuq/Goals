import { useMemo, useState } from 'react';
import axios from 'axios';
import {
  useApproveGoalType,
  useApproveUnit,
  useRejectGoalType,
  useRejectUnit,
} from '../../hooks/useCategories';
import type { CategoryUnit } from '../../types';
import { useToast } from '../Toast';
import {
  TypeDraft,
  draftEdits,
  makeDraft,
  rateChanged,
  unitToBase,
  validateDraft,
} from '../goals/typeDraft';
import { RequestItem } from './requests';

function errorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err) && typeof err.response?.data?.error === 'string')
    return err.response.data.error;
  return fallback;
}

/** The draft an admin edits for a request: the proposed type, or the approved type plus the new unit. */
function draftFor(item: RequestItem): TypeDraft {
  if (item.kind === 'type') return makeDraft(item.req);
  const { category } = item.req;
  const proposed: CategoryUnit = {
    id: item.req.id,
    name: item.req.name,
    to_base: item.req.to_base,
    is_main: false,
    sort_order: category.units.length,
  };
  return makeDraft({
    name: category.name,
    icon: category.icon,
    goal_type: 'accumulation',
    units: [...category.units, proposed],
  });
}

/**
 * The state of reviewing one request: the editable draft, the note shown if it is not approved,
 * and approve / reject calls that report whether they worked. Make a new one per request (key it).
 */
export function useRequestReview(item: RequestItem) {
  const { showToast } = useToast();
  const approveType = useApproveGoalType();
  const rejectType = useRejectGoalType();
  const approveUnit = useApproveUnit();
  const rejectUnit = useRejectUnit();

  const original = useMemo(() => draftFor(item), [item]);
  const [draft, setDraft] = useState<TypeDraft>(original);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  // For a unit request only the proposed unit's rate can change
  const proposedUnit =
    item.kind === 'unit' ? draft.units.find((u) => u.id === item.req.id) : undefined;
  const edited =
    item.kind === 'type'
      ? draftEdits(original, draft).changed
      : !!proposedUnit && rateChanged(proposedUnit);
  const busy =
    approveType.isPending || rejectType.isPending || approveUnit.isPending || rejectUnit.isPending;

  const approve = async (): Promise<boolean> => {
    setError(null);
    try {
      if (item.kind === 'type') {
        const problem = validateDraft(draft, { requireRates: true });
        if (problem) {
          setError(problem);
          return false;
        }
        await approveType.mutateAsync({
          id: item.req.id,
          edits: draftEdits(original, draft).edits,
        });
      } else {
        const toBase = proposedUnit ? unitToBase(proposedUnit) : null;
        if (toBase === null) {
          setError(`Say how ${item.req.name} compares to ${item.req.category.name}'s main unit.`);
          return false;
        }
        await approveUnit.mutateAsync({
          unitId: item.req.id,
          to_base: edited ? toBase : undefined,
        });
      }
      showToast({ message: `${item.req.name} approved`, severity: 'success' });
      return true;
    } catch (err) {
      setError(errorMessage(err, 'Could not approve this request. Please try again.'));
      return false;
    }
  };

  const reject = async (): Promise<boolean> => {
    setError(null);
    const trimmed = note.trim() || undefined;
    try {
      if (item.kind === 'type') await rejectType.mutateAsync({ id: item.req.id, note: trimmed });
      else await rejectUnit.mutateAsync({ unitId: item.req.id, note: trimmed });
      showToast({ message: `${item.req.name} not approved`, severity: 'info' });
      return true;
    } catch (err) {
      setError(errorMessage(err, 'Could not update this request. Please try again.'));
      return false;
    }
  };

  return { draft, setDraft, proposedUnit, note, setNote, edited, busy, error, approve, reject };
}

export type RequestReview = ReturnType<typeof useRequestReview>;
