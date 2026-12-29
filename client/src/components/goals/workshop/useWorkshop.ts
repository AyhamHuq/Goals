import { useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import type { Category, Goal } from '../../../types';
import type { CreateGoalInput } from '../../../api/goals';
import { useCategories, useProposeGoalType, useProposeUnit } from '../../../hooks/useCategories';
import { useCreateGoal, useGoalsInMonths, useRecentPace, useUpdateGoal } from '../../../hooks/useGoals';
import { useProgress } from '../../../hooks/useProgress';
import { useSeasons } from '../../../hooks/useSeasons';
import { useUserContext } from '../../../context/UserContext';
import { seasonBaseName } from '../../../utils/seasons';
import { parsePositive, toBaseFromReference } from '../../../utils/unitRates';
import { useToast } from '../../Toast';
import { DetailsErrors, DetailsState, SelectedType, effectiveUnit, referenceUnit } from '../goalFormState';
import { TypeDraft, proposalPayload, unitToBase, validateDraft } from '../typeDraft';
import { errorMessage } from '../../../utils/apiError';
import { overlapNote, paceCheck, readingRate } from './checks';
import { GoalDraft, WhenState, datesProblem, draftGoal, draftRange, draftToPayload, isOneMonth, monthsIn, newDraft } from './draft';
import { ScheduleDraft, draftProblem, plannedGoal, settleDaysOff } from './schedule/scheduleDraft';

export interface WorkshopProps {
  open: boolean;
  onClose: () => void;
  /** Editing this goal: approved types and units only, no proposals */
  goal?: Goal;
  userId: string;
  /** The month being viewed: what "This month" means */
  periodKey: string;
  /** Moving a not-approved goal to this approved type (and unit): the target is asked for again */
  moveTo?: { category_id: string; unit?: string };
  /** Edit mode: open on the list of types */
  startAtPick?: boolean;
  /** Edit mode: open on the schedule */
  startAtSchedule?: boolean;
  /** New goal: offers "A big goal" above the types */
  onBigGoal?: () => void;
  /** A smaller goal of a big goal: its id once it exists, and its by-when date */
  prefill?: { bigGoalId?: string; end: string | null };
  /** Hands the filled-in goal back instead of saving it (a big goal saves it with itself) */
  collect?: (goal: CreateGoalInput, typeName: string, icon: string | null, waiting: boolean) => void;
}

/** The steps in order. Proposing a type happens inside "what". */
export const STEPS = ['what', 'amount', 'schedule', 'review'] as const;
export type Step = (typeof STEPS)[number];
export type View = Step | 'propose';

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const toSelected = (c: Category): SelectedType => ({
  id: c.id,
  name: c.name,
  icon: c.icon,
  goal_type: c.goal_type,
  units: c.units,
  isNew: false,
});

const UNIT_FIELDS = ['unit', 'addingUnit', 'newUnitName', 'newUnitRate', 'newUnitRef'] as const;

const todayKey = () => format(new Date(), 'yyyy-MM-dd');

/** A new draft, running up to the by-when date when there is one still ahead. */
function startDraft(today: string, goal: Goal | undefined, prefill: WorkshopProps['prefill']): GoalDraft {
  const draft = newDraft(today, goal);
  if (!prefill?.end || prefill.end < today) return draft;
  return { ...draft, when: { ...draft.when, kind: 'own', start: today, end: prefill.end } };
}

const entryView = (props: Pick<WorkshopProps, 'goal' | 'moveTo' | 'startAtPick' | 'startAtSchedule'>): View => {
  if (!props.goal || props.startAtPick) return 'what';
  if (props.moveTo) return 'amount';
  return props.startAtSchedule ? 'schedule' : 'review';
};

/** The goal workshop's state: what is chosen so far, where the person is, and saving it. */
export function useWorkshop({
  open,
  onClose,
  goal,
  userId,
  periodKey,
  moveTo,
  startAtPick = false,
  startAtSchedule = false,
  prefill,
  collect,
}: WorkshopProps) {
  const { selectedUser } = useUserContext();
  const { showToast } = useToast();
  const isAdmin = selectedUser?.role === 'admin';
  const isEdit = !!goal;

  const { data: categories = [], isLoading: categoriesLoading } = useCategories(selectedUser?.group_id);
  const { data: seasons = [] } = useSeasons();
  const createGoal = useCreateGoal();
  const updateGoal = useUpdateGoal();
  const proposeType = useProposeGoalType();
  const proposeUnit = useProposeUnit();

  const [today, setToday] = useState(todayKey);
  const [draft, setDraft] = useState<GoalDraft>(() => startDraft(today, goal, prefill));
  const [view, setView] = useState<View>(() => entryView({ goal, moveTo, startAtPick, startAtSchedule }));
  /** The furthest step reached, so the desktop rail can offer the way back to it */
  const [reached, setReached] = useState(0);
  const [errors, setErrors] = useState<DetailsErrors>({});
  const [proposeError, setProposeError] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<{ text: string } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // What the server already accepted during this submit, so a retry after a failed goal save does
  // not propose the same type or unit twice (that would answer 409)
  const created = useRef<{ typeId?: string; unit?: string }>({});

  /** The draft the workshop opened with: any other object means something was chosen or typed */
  const opened = useRef(draft);

  // The heading of each new step takes focus, so keyboard and screen reader users follow along
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownView = useRef<View>(view);

  useEffect(() => {
    if (!open) return;
    const now = todayKey();
    const next = startDraft(now, goal, prefill);
    if (goal && moveTo) {
      next.selection = { kind: 'existing', id: moveTo.category_id };
      next.details = { ...next.details, target: '', unit: moveTo.unit ?? '' };
    }
    const entry = entryView({ goal, moveTo, startAtPick, startAtSchedule });
    created.current = {};
    opened.current = next;
    shownView.current = entry;
    setToday(now);
    setDraft(next);
    setView(entry);
    setReached(goal ? STEPS.length - 1 : 0);
    setErrors({});
    setProposeError(null);
    setScheduleError(null);
    setSubmitError(null);
    // Reset only when the dialog opens or is pointed at another goal; the goal object itself changes identity on every render of its parent
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal?.id, moveTo?.category_id, moveTo?.unit, startAtPick, startAtSchedule]);

  const { selection, proposal, details } = draft;

  const proposedType = useMemo<SelectedType | null>(() => {
    if (!proposal.name.trim()) return null;
    return {
      id: null,
      name: proposal.name.trim(),
      icon: proposal.icon,
      goal_type: proposal.goal_type,
      units: proposal.units
        .filter((u) => u.name.trim())
        .map((u, i) => ({
          id: u.key,
          name: u.name.trim(),
          to_base: unitToBase(u),
          is_main: u.isMain,
          sort_order: i,
        })),
      isNew: true,
    };
  }, [proposal]);

  const approved =
    selection.kind === 'existing' ? categories.find((c) => c.id === selection.id) : undefined;
  const type: SelectedType | null =
    selection.kind === 'proposed' ? proposedType : approved ? toSelected(approved) : null;
  // Without a type (none picked, or the goal's was refused) there is only the list to choose from
  const shown: View = view !== 'propose' && !type && !categoriesLoading ? 'what' : view;

  useEffect(() => {
    if (shownView.current === shown) return;
    shownView.current = shown;
    headingRef.current?.focus({ preventScroll: true });
  }, [shown]);

  const goTo = (next: View) => {
    // Dates off that were filled in but not added go along
    if (shown === 'schedule' && bare) setDraft((d) => ({ ...d, schedule: settleDaysOff(d.schedule, bare) }));
    setView(next);
    if (next !== 'propose') setReached((r) => Math.max(r, STEPS.indexOf(next)));
  };

  const patchDetails = (patch: Partial<DetailsState>) => {
    setDraft((d) => ({ ...d, details: { ...d.details, ...patch } }));
    // A message goes once its field is changed
    setErrors(({ target, start, unit, dates }) => ({
      target: 'target' in patch ? undefined : target,
      start: 'start' in patch ? undefined : start,
      unit: UNIT_FIELDS.some((f) => f in patch) ? undefined : unit,
      dates,
    }));
  };
  const patchWhen = (patch: Partial<WhenState>) => {
    setDraft((d) => ({ ...d, when: { ...d.when, ...patch } }));
    setErrors((e) => ({ ...e, dates: undefined }));
  };
  const patchSchedule = (patch: Partial<ScheduleDraft>) => {
    setDraft((d) => ({ ...d, schedule: { ...d.schedule, ...patch } }));
    setScheduleError(null);
  };
  const setProposal = (next: TypeDraft) => setDraft((d) => ({ ...d, proposal: next }));

  const pickType = (id: string) => {
    setDraft((d) => ({
      ...d,
      selection: { kind: 'existing', id },
      details: {
        ...d.details,
        unit: '',
        addingUnit: false,
        newUnitName: '',
        newUnitRate: '',
        newUnitRef: '',
        start: '',
      },
    }));
    setErrors({});
    goTo('amount');
  };

  const pickProposed = () => {
    setDraft((d) => ({ ...d, selection: { kind: 'proposed' }, details: { ...d.details, unit: '', addingUnit: false } }));
    goTo('amount');
  };

  const continueFromPropose = () => {
    const problem = validateDraft(proposal);
    setProposeError(problem);
    if (!problem) pickProposed();
  };

  // ── What the draft says ───────────────────────────────────────────────────
  const range = draftRange(draft, periodKey);
  const season = draft.when.kind === 'season' ? seasons.find((s) => s.id === draft.when.season?.id) : undefined;
  const rangeProblem = isOneMonth(draft.when.kind) ? undefined : datesProblem(range.start, range.end);
  const measurement = type?.goal_type === 'measurement';
  const unit = type ? effectiveUnit(type, details) : '';
  const newUnitName = details.newUnitName.trim();
  const newRate = parsePositive(details.newUnitRate);
  const reference = type ? referenceUnit(type, details) : undefined;
  const toBase = details.addingUnit
    ? newRate !== null && reference?.to_base != null
      ? toBaseFromReference(newRate, reference.to_base)
      : null
    : (type?.units.find((u) => sameName(u.name, unit))?.to_base ?? null);

  const needsApproval = !isEdit && !isAdmin && !!type && (type.isNew || details.addingUnit);
  let approvalText: string | null = null;
  if (needsApproval && type) {
    approvalText = type.isNew
      ? `${type.name} is a new type, so an admin needs to approve it.`
      : newUnitName
        ? `The unit ${newUnitName} is new, so an admin needs to approve it.`
        : "New units need an admin's approval.";
  }

  const bare = type ? draftGoal(draft, type.goal_type, periodKey) : null;
  /** The goal with the schedule as it stands, for the curve and the review */
  const plan = bare ? plannedGoal(draft.schedule, bare) : null;

  const onAmount = open && shown === 'amount';
  const onSchedule = open && shown === 'schedule';
  const { data: average } = useRecentPace((onAmount || onSchedule) && type?.id && !measurement ? type.id : undefined);
  const goals = useGoalsInMonths(
    userId,
    onAmount && type?.id && !rangeProblem ? monthsIn(range.start, range.end) : [],
  );
  const target = parsePositive(details.target);
  const check =
    type && !measurement && !rangeProblem
      ? paceCheck({ average, frequency: details.frequency, target, unit, toBase, ...range })
      : null;
  const rate =
    measurement && !rangeProblem
      ? readingRate({ from: parsePositive(details.start), to: target, unit, ...range })
      : null;
  const overlap =
    type?.id && !rangeProblem
      ? overlapNote({ goals, categoryId: type.id, typeName: type.name, today, excludeId: goal?.id, ...range })
      : null;

  // Entries stay with a goal whose dates move away from them
  const datesChanged = !!goal && !rangeProblem && (range.start > goal.start_date || range.end < goal.end_date);
  const { data: entries = [] } = useProgress(open && datesChanged ? goal.id : undefined);
  const outside = datesChanged
    ? entries.filter((e) => {
        const day = e.logged_for.slice(0, 10);
        return day < range.start || day > range.end;
      }).length
    : 0;
  const outsideNote =
    outside === 0
      ? null
      : outside === 1
        ? '1 entry falls outside these dates. It still counts toward this goal.'
        : `${outside} entries fall outside these dates. They still count toward this goal.`;

  // ── Saving ────────────────────────────────────────────────────────────────
  const validate = (): boolean => {
    if (!type) return false;
    const next: DetailsErrors = {};
    if (target === null) next.target = 'Enter a number above zero.';
    if (measurement && parsePositive(details.start) === null) next.start = 'Enter your current reading.';
    if (rangeProblem) next.dates = rangeProblem;
    if (details.addingUnit) {
      if (!newUnitName) next.unit = 'Name the new unit.';
      else if (type.units.some((u) => sameName(u.name, newUnitName)))
        next.unit = `${newUnitName} is already a unit of ${type.name}.`;
      else if (newRate === null || reference?.to_base == null)
        next.unit = 'Say how the new unit compares to an existing one.';
    } else if (!unit) {
      next.unit = 'Choose a unit.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const validateSchedule = (): boolean => {
    const problem = bare ? draftProblem(draft.schedule, bare) : null;
    setScheduleError(problem ? { text: problem } : null);
    return !problem;
  };

  const submit = async () => {
    if (!type) return;
    if (!validate()) {
      goTo('amount');
      return;
    }
    if (!validateSchedule()) {
      goTo('schedule');
      return;
    }
    setSubmitError(null);
    setSubmitting(true);
    try {
      let categoryId = type.id;
      if (type.isNew) {
        if (!created.current.typeId) {
          const res = await proposeType.mutateAsync(proposalPayload(proposal));
          created.current.typeId = res.category.id;
        }
        categoryId = created.current.typeId;
      } else if (details.addingUnit && created.current.unit !== unit) {
        await proposeUnit.mutateAsync({
          categoryId: type.id as string,
          name: unit,
          to_base: toBaseFromReference(newRate as number, reference?.to_base as number),
        });
        created.current.unit = unit;
      }

      const payload = draftToPayload(draft, {
        userId,
        categoryId: categoryId as string,
        unit,
        goalType: type.goal_type,
        periodKey,
        editing: goal,
      });
      if (prefill?.bigGoalId) payload.big_goal_id = prefill.bigGoalId;
      if (collect) {
        collect(payload, type.name, type.icon, needsApproval);
      } else if (goal) {
        await updateGoal.mutateAsync({ id: goal.id, data: payload });
        showToast({ message: 'Goal updated!', severity: 'success' });
      } else {
        await createGoal.mutateAsync(payload);
        showToast({
          message: needsApproval
            ? 'Goal created. It will wait for an admin to approve it.'
            : 'Goal created!',
          severity: 'success',
        });
      }
      onClose();
    } catch (err) {
      setSubmitError(errorMessage(err, 'Failed to save goal. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  // ── Moving between steps ──────────────────────────────────────────────────
  const entry = entryView({ goal, moveTo, startAtPick, startAtSchedule });
  // Back closes the workshop on the step it opened on, and when there is no type to go on with
  const backCloses = shown !== 'propose' && (shown === entry || (shown === 'what' && !type));
  const back = () => {
    if (backCloses) onClose();
    else if (shown === 'propose') goTo('what');
    else if (shown === 'review') goTo('schedule');
    else if (shown === 'schedule') goTo(entry === 'review' ? 'review' : 'amount');
    else if (shown === 'amount') goTo(entry === 'review' ? 'review' : 'what');
    else goTo(entry);
  };

  /**
   * Escape, or a click outside the dialog. Once something is filled in, neither throws it away:
   * Escape goes back a step and the click does nothing.
   */
  const dismiss = (reason: 'backdropClick' | 'escapeKeyDown') => {
    if (submitting) return;
    if (draft === opened.current) onClose();
    else if (reason === 'escapeKeyDown') back();
  };

  const saveLabel = isEdit
    ? 'Save changes'
    : collect
      ? 'Add goal'
      : needsApproval
        ? 'Create and send for approval'
        : 'Create goal';
  /** A plain month goal is saved from the amount step; anything longer is scheduled and reviewed */
  const toSchedule = shown === 'amount' && !isOneMonth(draft.when.kind);
  const openSchedule = () => {
    if (validate()) goTo('schedule');
  };
  const primary =
    shown === 'propose'
      ? { label: 'Continue to goal details', onClick: continueFromPropose }
      : shown === 'what'
        ? null
        : toSchedule
          ? { label: 'Next: your schedule', onClick: openSchedule }
          : shown === 'schedule'
            ? {
                label: 'Next: check your plan',
                onClick: () => {
                  if (!validate()) goTo('amount');
                  else if (validateSchedule()) goTo('review');
                },
              }
            : { label: saveLabel, onClick: () => void submit() };
  /** Under "Create goal" on a month goal, for those who want more than a steady month */
  const secondary =
    shown === 'amount' && !toSchedule ? { label: 'Set a schedule first', onClick: openSchedule } : null;

  return {
    isEdit,
    isAdmin,
    today,
    seasons,
    seasonName: season ? seasonBaseName(season.name) : null,
    draft,
    view: shown,
    reached,
    categories,
    categoriesLoading,
    type,
    proposedType,
    errors,
    proposeError,
    submitError,
    submitting,
    approvalText,
    range,
    plan,
    average,
    toBase,
    scheduleError,
    unit,
    check,
    rate,
    overlap,
    outsideNote,
    headingRef,
    primary,
    secondary,
    backCloses,
    back,
    dismiss,
    goTo,
    pickType,
    pickProposed,
    patchDetails,
    patchWhen,
    patchSchedule,
    setProposal,
  };
}

export type Workshop = ReturnType<typeof useWorkshop>;
