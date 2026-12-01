import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import {
  Box,
  Button,
  ButtonBase,
  CircularProgress,
  Dialog,
  IconButton,
  Typography,
} from '@mui/material';
import { endOfMonth, format, parseISO } from 'date-fns';
import { Category, Goal } from '../../types';
import { useCreateGoal, useUpdateGoal } from '../../hooks/useGoals';
import { useCategories, useProposeGoalType, useProposeUnit } from '../../hooks/useCategories';
import { useUserContext } from '../../context/UserContext';
import { COLORS, FONTS } from '../../theme/tokens';
import { parsePositive, toBaseFromReference } from '../../utils/unitRates';
import { useToast } from '../Toast';
import { useIsDesktop } from '../shell/shell';
import { BackIcon, CloseIcon, PlusIcon, TypeBadge } from '../shell/icons';
import GoalDetailsFields from './GoalDetailsFields';
import ProposeTypeForm from './ProposeTypeForm';
import {
  DetailsErrors,
  DetailsState,
  SelectedType,
  effectiveUnit,
  emptyDetails,
  referenceUnit,
  unitList,
} from './goalFormState';
import { TypeDraft, emptyDraft, proposalPayload, unitToBase, validateDraft } from './typeDraft';

interface GoalFormDialogProps {
  open: boolean;
  onClose: () => void;
  /** Editing this goal: approved types and units only, no proposals */
  goal?: Goal;
  userId: string;
  periodKey: string;
  /** Moving a not-approved goal to this approved type (and unit): the target is asked for again */
  moveTo?: { category_id: string; unit?: string };
  /** Edit mode: open on the list of types instead of the details */
  startAtPick?: boolean;
}

type Step = 'pick' | 'details' | 'propose';
type Selection = { kind: 'none' } | { kind: 'existing'; id: string } | { kind: 'proposed' };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The server's own message for a failed call (409 "name taken", 400 "unknown unit"), or a fallback. */
function errorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err) && typeof err.response?.data?.error === 'string')
    return err.response.data.error;
  return fallback;
}

function toSelected(c: Category): SelectedType {
  return {
    id: c.id,
    name: c.name,
    icon: c.icon,
    goal_type: c.goal_type,
    units: c.units,
    isNew: false,
  };
}

/** The phone's first step: a two-column grid of the group's types and a dashed "Propose a type" card. */
function TypeGrid({
  types,
  onPick,
  onPropose,
}: {
  types: Category[];
  onPick: (id: string) => void;
  onPropose?: () => void;
}) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Typography
          component="h1"
          sx={{
            fontFamily: FONTS.display,
            fontSize: 28,
            fontWeight: 600,
            letterSpacing: '-0.02em',
            lineHeight: 1.15,
          }}
        >
          What kind of goal?
        </Typography>
        <Typography sx={{ fontSize: 15, color: COLORS.muted }}>
          Types are shared by your group, so everyone&apos;s progress adds up the same way.
        </Typography>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1.25 }}>
        {types.map((t) => (
          <ButtonBase
            key={t.id}
            onClick={() => onPick(t.id)}
            sx={{
              minHeight: 104,
              textAlign: 'left',
              bgcolor: COLORS.surface,
              border: `1px solid ${COLORS.border}`,
              borderRadius: '18px',
              p: 1.75,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 1.25,
              color: COLORS.ink,
              fontFamily: FONTS.body,
              '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
            }}
          >
            <TypeBadge icon={t.icon} size={36} />
            <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                {t.name}
              </Box>
              <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                {unitList(t)}
              </Box>
            </Box>
          </ButtonBase>
        ))}
        {onPropose && (
          <ButtonBase
            onClick={onPropose}
            sx={{
              minHeight: 104,
              textAlign: 'left',
              border: '1.5px dashed #CFCBC2',
              borderRadius: '18px',
              p: 1.75,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 1.25,
              color: COLORS.ink,
              fontFamily: FONTS.body,
              '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
            }}
          >
            <Box
              component="span"
              aria-hidden="true"
              sx={{
                width: 36,
                height: 36,
                borderRadius: '12px',
                bgcolor: COLORS.segBg,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <PlusIcon size={20} />
            </Box>
            <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                Propose a type
              </Box>
              <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                An admin approves it
              </Box>
            </Box>
          </ButtonBase>
        )}
      </Box>
    </Box>
  );
}

/** The desktop dialog's left column: "Your group's types", the one being proposed, and a propose button. */
function TypeNav({
  types,
  selectedId,
  proposed,
  proposing,
  onPick,
  onPropose,
  onPickProposed,
}: {
  types: Category[];
  selectedId: string | undefined;
  proposed: SelectedType | null;
  proposing: boolean;
  onPick: (id: string) => void;
  onPropose?: () => void;
  onPickProposed: () => void;
}) {
  const item = (
    key: string,
    selected: boolean,
    onClick: () => void,
    icon: string | null,
    name: string,
    sub: string,
  ) => (
    <ButtonBase
      key={key}
      onClick={onClick}
      aria-current={selected ? 'true' : undefined}
      sx={{
        minHeight: 52,
        px: 1.25,
        py: 0.75,
        borderRadius: '14px',
        border: selected ? `2px solid ${COLORS.ink}` : '2px solid transparent',
        bgcolor: selected ? COLORS.surface : 'transparent',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-start',
        gap: 1.25,
        textAlign: 'left',
        color: COLORS.ink,
        fontFamily: FONTS.body,
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
      }}
    >
      <TypeBadge icon={icon} size={32} />
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Box component="span" sx={{ fontSize: 14, fontWeight: 600 }}>
          {name}
        </Box>
        <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
          {sub}
        </Box>
      </Box>
    </ButtonBase>
  );

  return (
    <Box
      component="nav"
      aria-label="Goal type"
      sx={{
        flex: '1 1 260px',
        p: '20px 16px',
        boxSizing: 'border-box',
        borderRight: `1px solid ${COLORS.border}`,
        bgcolor: '#F0EEE8',
        display: 'flex',
        flexDirection: 'column',
        gap: 0.5,
      }}
    >
      <Box
        component="span"
        sx={{
          fontSize: 12,
          fontWeight: 600,
          color: COLORS.muted,
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
          px: 1,
          pb: 1,
        }}
      >
        Your group&apos;s types
      </Box>
      {types.map((t) =>
        item(
          t.id,
          !proposing && selectedId === t.id,
          () => onPick(t.id),
          t.icon,
          t.name,
          unitList(t),
        ),
      )}
      {proposed &&
        item(
          'proposed',
          !proposing && selectedId === undefined,
          onPickProposed,
          proposed.icon,
          proposed.name || 'New type',
          'New type · needs approval',
        )}
      {onPropose && (
        <ButtonBase
          onClick={onPropose}
          sx={{
            mt: 0.75,
            minHeight: 48,
            px: 1.5,
            borderRadius: '14px',
            border: proposing ? `2px solid ${COLORS.ink}` : '1.5px dashed #CFCBC2',
            justifyContent: 'flex-start',
            fontSize: 14,
            fontWeight: 600,
            color: COLORS.ink,
            fontFamily: FONTS.body,
            '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
          }}
        >
          + Propose a new type
        </ButtonBase>
      )}
    </Box>
  );
}

export default function GoalFormDialog({
  open,
  onClose,
  goal,
  userId,
  periodKey,
  moveTo,
  startAtPick = false,
}: GoalFormDialogProps) {
  const { selectedUser } = useUserContext();
  const { showToast } = useToast();
  const isDesktop = useIsDesktop();
  const groupId = selectedUser?.group_id;
  const isAdmin = selectedUser?.role === 'admin';
  const isEdit = !!goal;

  const { data: categories = [], isLoading: categoriesLoading } = useCategories(groupId);
  const createGoal = useCreateGoal();
  const updateGoal = useUpdateGoal();
  const proposeType = useProposeGoalType();
  const proposeUnit = useProposeUnit();

  const [step, setStep] = useState<Step>('pick');
  const [selection, setSelection] = useState<Selection>({ kind: 'none' });
  const [form, setForm] = useState<DetailsState>(emptyDetails);
  const [proposal, setProposal] = useState<TypeDraft>(emptyDraft);
  const [errors, setErrors] = useState<DetailsErrors>({});
  const [proposeError, setProposeError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // What the server already accepted during this submit, so a retry after a failed goal save does
  // not propose the same type or unit twice (that would answer 409)
  const created = useRef<{ typeId?: string; unit?: string }>({});

  useEffect(() => {
    if (!open) return;
    created.current = {};
    setErrors({});
    setProposeError(null);
    setSubmitError(null);
    setProposal(emptyDraft());
    if (goal) {
      const categoryId = moveTo?.category_id ?? goal.category_id;
      setSelection(categoryId ? { kind: 'existing', id: categoryId } : { kind: 'none' });
      setForm({
        ...emptyDetails,
        title: goal.title,
        frequency: goal.frequency_type,
        target: moveTo ? '' : String(goal.target_value),
        start: goal.start_value != null ? String(goal.start_value) : '',
        unit: moveTo ? (moveTo.unit ?? '') : goal.unit,
      });
      setStep(startAtPick ? 'pick' : 'details');
    } else {
      setSelection({ kind: 'none' });
      setForm(emptyDetails);
      setStep('pick');
    }
    // Reset only when the dialog opens or is pointed at another goal; the goal object itself changes identity on every render of its parent
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal?.id, moveTo?.category_id, moveTo?.unit, startAtPick]);

  const proposedType = useMemo<SelectedType | null>(() => {
    if (selection.kind !== 'proposed') return null;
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
  }, [selection, proposal]);

  // On desktop the first type is chosen until the person picks another
  const approved = useMemo(() => {
    if (selection.kind === 'existing') return categories.find((c) => c.id === selection.id);
    if (selection.kind === 'none' && isDesktop && !isEdit) return categories[0];
    return undefined;
  }, [selection, categories, isDesktop, isEdit]);
  const selectedType: SelectedType | null =
    proposedType ?? (approved ? toSelected(approved) : null);

  // The desktop dialog has no separate "pick" step: the type list is always beside the form
  const shownStep: Step =
    step === 'pick' && isDesktop ? 'details' : step === 'details' && !selectedType ? 'pick' : step;

  const patchForm = (patch: Partial<DetailsState>) => setForm((f) => ({ ...f, ...patch }));

  const pickType = (id: string) => {
    setSelection({ kind: 'existing', id });
    setForm((f) => ({
      ...f,
      unit: '',
      addingUnit: false,
      newUnitName: '',
      newUnitRate: '',
      newUnitRef: '',
      start: '',
    }));
    setErrors({});
    setStep('details');
  };

  const continueFromPropose = () => {
    const problem = validateDraft(proposal);
    if (problem) {
      setProposeError(problem);
      return;
    }
    setProposeError(null);
    setSelection({ kind: 'proposed' });
    setForm((f) => ({ ...f, unit: '', addingUnit: false }));
    setStep('details');
  };

  const monthDate = parseISO(`${periodKey}-01`);
  const monthName = format(monthDate, 'MMMM');
  const endLabel = format(endOfMonth(monthDate), 'MMM d');

  const newUnitName = form.newUnitName.trim();
  const needsApproval =
    !isEdit && !isAdmin && !!selectedType && (selectedType.isNew || form.addingUnit);
  let approvalText: string | null = null;
  if (needsApproval && selectedType) {
    approvalText = selectedType.isNew
      ? `${selectedType.name} is a new type, so an admin needs to approve it.`
      : newUnitName
        ? `The unit ${newUnitName} is new, so an admin needs to approve it.`
        : "New units need an admin's approval.";
  }

  const validate = (): boolean => {
    if (!selectedType) return false;
    const next: DetailsErrors = {};
    if (parsePositive(form.target) === null) next.target = 'Enter a number above zero.';
    if (selectedType.goal_type === 'measurement' && parsePositive(form.start) === null)
      next.start = 'Enter your current reading.';
    if (form.addingUnit) {
      const reference = referenceUnit(selectedType, form);
      if (!newUnitName) next.unit = 'Name the new unit.';
      else if (selectedType.units.some((u) => sameName(u.name, newUnitName)))
        next.unit = `${newUnitName} is already a unit of ${selectedType.name}.`;
      else if (parsePositive(form.newUnitRate) === null || reference?.to_base == null)
        next.unit = 'Say how the new unit compares to an existing one.';
    } else if (!effectiveUnit(selectedType, form)) {
      next.unit = 'Choose a unit.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async () => {
    if (!selectedType || !validate()) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      let categoryId = selectedType.id;
      const unit = effectiveUnit(selectedType, form);

      if (selectedType.isNew) {
        if (!created.current.typeId) {
          const res = await proposeType.mutateAsync(proposalPayload(proposal));
          created.current.typeId = res.category.id;
        }
        categoryId = created.current.typeId;
      } else if (form.addingUnit && created.current.unit !== unit) {
        const reference = referenceUnit(selectedType, form);
        await proposeUnit.mutateAsync({
          categoryId: selectedType.id as string,
          name: unit,
          to_base: toBaseFromReference(
            parsePositive(form.newUnitRate) as number,
            reference?.to_base as number,
          ),
        });
        created.current.unit = unit;
      }

      const measurement = selectedType.goal_type === 'measurement';
      const payload = {
        user_id: userId,
        category_id: categoryId,
        period_key: periodKey,
        title: form.title.trim(),
        target_value: Number(form.target),
        unit,
        frequency_type: measurement ? ('total' as const) : form.frequency,
        goal_type: selectedType.goal_type,
        ...(measurement && { start_value: Number(form.start) }),
      };
      if (goal) {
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

  const ctaLabel =
    shownStep === 'propose'
      ? 'Continue to goal details'
      : isEdit
        ? 'Save changes'
        : needsApproval
          ? 'Create and send for approval'
          : 'Create goal';
  const onCta = shownStep === 'propose' ? continueFromPropose : () => void submit();
  const ctaDisabled = submitting || (shownStep === 'details' && !selectedType);

  const heading =
    isEdit && shownStep !== 'propose'
      ? shownStep === 'pick'
        ? 'Choose a type'
        : 'Edit goal'
      : shownStep === 'pick'
        ? 'New goal'
        : shownStep === 'propose'
          ? 'New type'
          : 'Goal details';

  const detailsBody = selectedType && (
    <GoalDetailsFields
      desktop={isDesktop}
      type={selectedType}
      form={form}
      onChange={patchForm}
      onChangeType={() => setStep('pick')}
      monthName={monthName}
      endLabel={endLabel}
      canAddUnit={!isEdit && !selectedType.isNew}
      errors={errors}
      approvalText={approvalText}
    />
  );

  const proposeBody = (
    <ProposeTypeForm
      draft={proposal}
      onChange={setProposal}
      isAdmin={isAdmin}
      error={proposeError}
      showHeading={!isDesktop}
    />
  );

  const errorAlert = submitError && (
    <Typography role="alert" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.danger, mt: 1.5 }}>
      {submitError}
    </Typography>
  );

  const cta = (
    <Button
      variant="contained"
      size="large"
      fullWidth={!isDesktop}
      onClick={onCta}
      disabled={ctaDisabled}
      startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : undefined}
    >
      {ctaLabel}
    </Button>
  );

  // ── Phone: a full-screen flow ──────────────────────────────────────────────
  if (!isDesktop) {
    // Back closes the form where there is no earlier step (the type list, or editing a goal)
    const backIsClose = shownStep === 'pick' || (shownStep === 'details' && isEdit);
    const back = () => (backIsClose ? onClose() : setStep('pick'));
    return (
      <Dialog
        open={open}
        onClose={onClose}
        fullScreen
        aria-label={isEdit ? 'Edit goal' : 'New goal'}
        PaperProps={{
          sx: { bgcolor: COLORS.bg, borderRadius: 0, display: 'flex', flexDirection: 'column' },
        }}
      >
        <Box
          component="header"
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            px: 1.5,
            pt: 'calc(28px + env(safe-area-inset-top, 0px))',
            height: 72,
            boxSizing: 'content-box',
            flexShrink: 0,
          }}
        >
          <IconButton
            aria-label={backIsClose ? 'Close' : 'Back'}
            onClick={back}
            sx={{ width: 44, height: 44 }}
          >
            {backIsClose ? <CloseIcon /> : <BackIcon />}
          </IconButton>
          <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
            {heading}
          </Typography>
          <Box sx={{ width: 44 }} />
        </Box>
        <Box
          sx={{
            flex: 1,
            overflowY: 'auto',
            px: 2.5,
            pt: 1.5,
            pb: 3,
            maxWidth: 560,
            width: '100%',
            mx: 'auto',
            boxSizing: 'border-box',
          }}
        >
          {categoriesLoading && shownStep !== 'propose' ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
              <CircularProgress />
            </Box>
          ) : shownStep === 'pick' ? (
            <TypeGrid
              types={categories}
              onPick={pickType}
              onPropose={isEdit ? undefined : () => setStep('propose')}
            />
          ) : shownStep === 'propose' ? (
            proposeBody
          ) : (
            detailsBody
          )}
        </Box>
        {shownStep !== 'pick' && (
          <Box
            sx={{
              flexShrink: 0,
              px: 2.5,
              pt: 3,
              pb: 'calc(28px + env(safe-area-inset-bottom, 0px))',
              background: `linear-gradient(to bottom, rgba(244,244,240,0) 0px, ${COLORS.bg} 24px)`,
            }}
          >
            <Box sx={{ maxWidth: 560, mx: 'auto' }}>
              {cta}
              {errorAlert}
            </Box>
          </Box>
        )}
      </Dialog>
    );
  }

  // ── Desktop: the type list beside the form ─────────────────────────────────
  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth={false}
      aria-label={isEdit ? 'Edit goal' : 'New goal'}
      PaperProps={{
        sx: {
          width: '100%',
          maxWidth: 920,
          bgcolor: COLORS.bg,
          borderRadius: '28px',
          overflow: 'hidden',
        },
      }}
    >
      <Box
        component="header"
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 3,
          py: 2.5,
          borderBottom: `1px solid ${COLORS.border}`,
        }}
      >
        <Typography
          component="h1"
          sx={{
            fontFamily: FONTS.display,
            fontSize: 22,
            fontWeight: 600,
            letterSpacing: '-0.01em',
          }}
        >
          {isEdit ? 'Edit goal' : 'New goal'}
        </Typography>
        <IconButton aria-label="Close" onClick={onClose} sx={{ width: 40, height: 40 }}>
          <CloseIcon size={20} />
        </IconButton>
      </Box>

      {/* The header and footer stay put; this middle area scrolls when the form outgrows the window */}
      <Box
        data-testid="new-goal-body"
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          flex: '1 1 auto',
          minHeight: 0,
          overflowY: 'auto',
        }}
      >
        <TypeNav
          types={categories}
          selectedId={approved?.id}
          proposed={proposedType}
          proposing={shownStep === 'propose'}
          onPick={pickType}
          onPropose={isEdit ? undefined : () => setStep('propose')}
          onPickProposed={() => setStep('details')}
        />
        <Box sx={{ flex: '2 1 420px', minWidth: 0, p: 3, boxSizing: 'border-box' }}>
          {categoriesLoading && shownStep !== 'propose' ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
              <CircularProgress />
            </Box>
          ) : shownStep === 'propose' ? (
            <>
              <Typography component="h2" sx={{ fontSize: 20, fontWeight: 600, mb: 2 }}>
                Propose a type
              </Typography>
              {proposeBody}
            </>
          ) : (
            detailsBody
          )}
          {errorAlert}
        </Box>
      </Box>

      <Box
        component="footer"
        sx={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: 1.25,
          px: 3,
          py: 2,
          borderTop: `1px solid ${COLORS.border}`,
          flexWrap: 'wrap',
        }}
      >
        <Button variant="outlined" size="large" onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        {cta}
      </Box>
    </Dialog>
  );
}
