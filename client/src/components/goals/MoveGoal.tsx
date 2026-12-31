import React, { useState } from 'react';
import axios from 'axios';
import { Box, Button, ButtonBase, Typography } from '@mui/material';
import type { Category, CategoryUnit, GoalWithProgress } from '../../types';
import { useUserContext } from '../../context/UserContext';
import { useCategories } from '../../hooks/useCategories';
import { useUpdateGoal } from '../../hooks/useGoals';
import { COLORS, CARD_SX, FONTS, REJECTED } from '../../theme/tokens';
import { decisionAttribution, toEditableGoal } from '../../utils/goalStatus';
import { parsePositive } from '../../utils/unitRates';
import { getMonthlyLabel } from '../../utils/frequency';
import { useToast } from '../Toast';
import { TypeBadge } from '../shell/icons';
import DeleteGoalDialog from './DeleteGoalDialog';
import { FieldError, Field, TextInput } from './fields';
import GoalFormDialog from './GoalFormDialog';

interface Suggestion {
  category: Category;
  unit: CategoryUnit;
}

/**
 * Where a not-approved goal most likely belongs: the same type's main unit, when the type itself
 * is approved (only the goal's unit was refused). Null when the type was refused too.
 */
export function useMoveSuggestion(goal: GoalWithProgress): Suggestion | null {
  const { selectedUser } = useUserContext();
  const { data: categories = [] } = useCategories(selectedUser?.group_id);
  const category = categories.find((c) => c.id === goal.category_id);
  const unit = category?.units.find((u) => u.is_main) ?? category?.units[0];
  return category && unit ? { category, unit } : null;
}

/** The goal as the edit form takes it, with a `moveTo` target and (for "Another type…") the type list first. */
function MoveForm({
  goal,
  open,
  onClose,
  moveTo,
  startAtPick,
}: {
  goal: GoalWithProgress;
  open: boolean;
  onClose: () => void;
  moveTo?: { category_id: string; unit: string };
  startAtPick?: boolean;
}) {
  return (
    <GoalFormDialog
      open={open}
      onClose={onClose}
      goal={toEditableGoal(goal)}
      userId={goal.user_id}
      periodKey={goal.period_key}
      moveTo={moveTo}
      startAtPick={startAtPick}
    />
  );
}

/** Phone: under a not-approved card, the suggested type to move to, or "Another type…". */
export function MoveSuggestionCard({ goal }: { goal: GoalWithProgress & { id: string } }) {
  const suggestion = useMoveSuggestion(goal);
  const [form, setForm] = useState<'suggested' | 'another' | null>(null);
  const title = goal.title || getMonthlyLabel(goal);

  return (
    <Box
      component="section"
      data-tour="move-goal"
      aria-label={`Move ${title} to an approved type`}
      sx={{ ...CARD_SX, p: '14px 16px', display: 'flex', flexDirection: 'column', gap: 1.25 }}
    >
      {suggestion ? (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
            <TypeBadge icon={suggestion.category.icon} size={36} />
            <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                {suggestion.category.name} · {suggestion.unit.name}
              </Typography>
              <Typography component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                Set a new target in {suggestion.unit.name}
              </Typography>
            </Box>
            <Button data-tour="move-suggested" size="small" variant="outlined" onClick={() => setForm('suggested')}>
              Use this
            </Button>
          </Box>
          <ButtonBase
            onClick={() => setForm('another')}
            sx={{
              alignSelf: 'flex-start',
              height: 40,
              px: 0.5,
              fontSize: 14,
              fontWeight: 600,
              fontFamily: FONTS.body,
              borderRadius: '8px',
            }}
          >
            Another type…
          </ButtonBase>
        </>
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Typography sx={{ flex: 1, fontSize: 14, color: COLORS.muted }}>
            Choose an approved type to keep this goal.
          </Typography>
          <Button size="small" variant="outlined" onClick={() => setForm('another')}>
            Another type…
          </Button>
        </Box>
      )}
      <MoveForm
        goal={goal}
        open={form !== null}
        onClose={() => setForm(null)}
        moveTo={
          form === 'suggested' && suggestion
            ? { category_id: suggestion.category.id, unit: suggestion.unit.name }
            : undefined
        }
        startAtPick={form === 'another'}
      />
    </Box>
  );
}

/** Desktop: the side panel for a not-approved goal, in the slot a goal's detail normally takes. */
export function MoveGoalPanel({ goal }: { goal: GoalWithProgress & { id: string } }) {
  const { showToast } = useToast();
  const suggestion = useMoveSuggestion(goal);
  const updateGoal = useUpdateGoal();
  const [choice, setChoice] = useState<'suggested' | 'another'>('suggested');
  const [target, setTarget] = useState('');
  const [start, setStart] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const title = goal.title || getMonthlyLabel(goal);

  const choose = suggestion ? choice : 'another';
  const measurement = suggestion?.category.goal_type === 'measurement';

  const move = async () => {
    setError(null);
    if (choose === 'another' || !suggestion) {
      setPickerOpen(true);
      return;
    }
    const targetValue = parsePositive(target);
    const startValue = parsePositive(start);
    if (targetValue === null || (measurement && startValue === null)) {
      setError(
        targetValue === null ? 'Enter a new target above zero.' : 'Enter your current reading.',
      );
      return;
    }
    try {
      await updateGoal.mutateAsync({
        id: goal.id,
        data: {
          category_id: suggestion.category.id,
          unit: suggestion.unit.name,
          target_value: targetValue,
          ...(measurement && { start_value: startValue }),
        },
      });
      showToast({ message: 'Goal moved. You can log it now.', severity: 'success' });
    } catch (err) {
      setError(
        axios.isAxiosError(err) && typeof err.response?.data?.error === 'string'
          ? err.response.data.error
          : 'Could not move the goal. Please try again.',
      );
    }
  };

  return (
    <Box
      component="section"
      data-tour="move-goal"
      aria-label={`${title}: not approved`}
      sx={{
        ...CARD_SX,
        borderRadius: '22px',
        p: 2.5,
        display: 'flex',
        flexDirection: 'column',
        gap: 2.25,
      }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Box
          component="span"
          sx={{
            fontSize: 12,
            fontWeight: 600,
            color: REJECTED.fg,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
          }}
        >
          Not approved
        </Box>
        <Typography component="h2" sx={{ m: 0, fontSize: 20, fontWeight: 600 }}>
          {title}
        </Typography>
      </Box>

      {goal.status_note ? (
        <Box
          component="blockquote"
          sx={{
            m: 0,
            p: '12px 14px',
            borderRadius: '14px',
            bgcolor: REJECTED.quote,
            fontSize: 14,
            lineHeight: 1.5,
          }}
        >
          &ldquo;{goal.status_note}&rdquo;
          <Box
            component="span"
            sx={{ display: 'block', mt: 0.75, fontSize: 12, color: COLORS.muted }}
          >
            {decisionAttribution(goal)}
          </Box>
        </Box>
      ) : (
        <Typography sx={{ fontSize: 14, color: COLORS.muted }}>
          {goal.status_decided_by
            ? `${goal.status_decided_by}, admin didn't approve this.`
            : "An admin didn't approve this."}
        </Typography>
      )}

      <Box
        component="fieldset"
        sx={{ border: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}
      >
        <Box component="legend" sx={{ fontSize: 13, fontWeight: 600, p: 0, mb: 1 }}>
          Move to an approved type
        </Box>
        {suggestion && (
          <Box
            component="label"
            data-tour="move-suggested"
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              p: '12px 14px',
              borderRadius: '14px',
              cursor: 'pointer',
              border:
                choose === 'suggested' ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.control}`,
              ...(choose === 'suggested' ? { p: '11px 13px' } : {}),
            }}
          >
            <input
              type="radio"
              name="move-choice"
              checked={choose === 'suggested'}
              onChange={() => setChoice('suggested')}
              style={{ width: 18, height: 18, accentColor: COLORS.ink }}
            />
            <Box component="span" sx={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <Box component="span" sx={{ fontSize: 14, fontWeight: 600 }}>
                {suggestion.category.name} · {suggestion.unit.name}
              </Box>
              <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                Suggested
              </Box>
            </Box>
          </Box>
        )}
        <Box
          component="label"
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1.5,
            p: '12px 14px',
            borderRadius: '14px',
            cursor: 'pointer',
            border:
              choose === 'another' ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.control}`,
            ...(choose === 'another' ? { p: '11px 13px' } : {}),
          }}
        >
          <input
            type="radio"
            name="move-choice"
            checked={choose === 'another'}
            onChange={() => setChoice('another')}
            style={{ width: 18, height: 18, accentColor: COLORS.ink }}
          />
          <Box component="span" sx={{ fontSize: 14, fontWeight: 600 }}>
            Another type…
          </Box>
        </Box>
      </Box>

      {suggestion && choose === 'suggested' && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'flex-end' }}>
          {measurement && (
            <Field label="Starting at">
              <TextInput
                figure
                height={46}
                inputMode="decimal"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                sx={{ width: 120, fontSize: 20 }}
              />
            </Field>
          )}
          <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1.25 }}>
            <Field label="New target">
              <TextInput
                data-tour="move-target"
                figure
                height={46}
                inputMode="decimal"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                sx={{ width: 120, fontSize: 20 }}
              />
            </Field>
            <Box component="span" sx={{ fontSize: 15, fontWeight: 600, pb: '12px' }}>
              {suggestion.unit.name} this month
            </Box>
          </Box>
        </Box>
      )}
      <FieldError>{error ?? undefined}</FieldError>

      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 1.25,
          flexWrap: 'wrap',
          pt: 0.5,
        }}
      >
        <Button variant="text" onClick={() => setDeleteOpen(true)} sx={{ color: REJECTED.fg }}>
          Delete goal
        </Button>
        <Button
          data-tour="move-save"
          variant="contained"
          size="large"
          onClick={() => void move()}
          disabled={updateGoal.isPending}
        >
          Move and keep goal
        </Button>
      </Box>

      <MoveForm goal={goal} open={pickerOpen} onClose={() => setPickerOpen(false)} startAtPick />
      <DeleteGoalDialog open={deleteOpen} goalId={goal.id} onClose={() => setDeleteOpen(false)} />
    </Box>
  );
}
