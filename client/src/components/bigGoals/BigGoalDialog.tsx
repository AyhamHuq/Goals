import React, { useRef, useState } from 'react';
import { Box, Button, ButtonBase, CircularProgress, Dialog, IconButton, Typography } from '@mui/material';
import { format } from 'date-fns';
import { COLORS, FONTS } from '../../theme/tokens';
import { useIsDesktop } from '../shell/shell';
import { BackIcon, CloseIcon, EyeIcon, SplitIcon } from '../shell/icons';
import { useToast } from '../Toast';
import StepHeading from '../goals/workshop/StepHeading';
import { useCreateBigGoal } from '../../hooks/useBigGoals';
import { useCreateGoal } from '../../hooks/useGoals';
import { errorMessage } from '../../utils/apiError';
import BigGoalFields, { BigGoalValues } from './BigGoalFields';
import SmallerGoalsStep from './SmallerGoalsStep';
import { useSmallerGoals } from './useSmallerGoals';
import type { BigGoal } from '../../types';

type How = 'split' | 'keep';

const CHOICES: { how: How; name: string; detail: string; icon: React.ReactNode }[] = [
  {
    how: 'split',
    name: 'Split it into smaller goals',
    detail: "You log the smaller goals. We'll suggest some to start from.",
    icon: <SplitIcon size={20} />,
  },
  {
    how: 'keep',
    name: 'Just keep it in sight',
    detail: 'Nothing to log and no reminders. It stays on Today until you mark it achieved.',
    icon: <EyeIcon size={20} />,
  },
];

function HowChoice({ value, onChange }: { value: How; onChange: (how: How) => void }) {
  return (
    <Box data-tour="big-goal-how" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box component="span" aria-hidden="true" sx={{ fontSize: 13, fontWeight: 600 }}>
        How do you want to go after it?
      </Box>
      <Box role="radiogroup" aria-label="How do you want to go after it?" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        {CHOICES.map((c) => {
          const checked = value === c.how;
          return (
            <ButtonBase
              key={c.how}
              role="radio"
              aria-checked={checked}
              onClick={() => onChange(c.how)}
              sx={{
                p: checked ? '13px' : '14px',
                gap: 1.5,
                display: 'flex',
                alignItems: 'flex-start',
                textAlign: 'left',
                borderRadius: '18px',
                border: checked ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.border}`,
                bgcolor: COLORS.surface,
                color: COLORS.ink,
                fontFamily: FONTS.body,
                '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
              }}
            >
              <Box
                component="span"
                aria-hidden="true"
                sx={{ width: 40, height: 40, flexShrink: 0, borderRadius: '13px', bgcolor: COLORS.segBg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              >
                {c.icon}
              </Box>
              <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <Box component="span" sx={{ fontSize: 16, fontWeight: 600 }}>
                  {c.name}
                </Box>
                <Box component="span" sx={{ fontSize: 13, lineHeight: 1.45, color: COLORS.muted }}>
                  {c.detail}
                </Box>
              </Box>
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
}

/**
 * Making a big goal: name it, then either keep it in sight or pick smaller goals. With `existing`
 * it opens on the smaller goals, to split a big goal that had none. Mounted only while open.
 */
export default function BigGoalDialog({
  userId,
  existing,
  onClose,
  onSaved,
}: {
  userId: string;
  existing?: BigGoal;
  onClose: () => void;
  /** The big goal was saved; `split` when smaller goals were chosen for it */
  onSaved: (id: string, split: boolean) => void;
}) {
  const desktop = useIsDesktop();
  const { showToast } = useToast();
  const createBigGoal = useCreateBigGoal();
  const createGoal = useCreateGoal();
  const [values, setValues] = useState<BigGoalValues>({
    title: existing?.title ?? '',
    note: existing?.note ?? '',
    targetDate: existing?.target_date ?? '',
  });
  const [how, setHow] = useState<How>('split');
  const [step, setStep] = useState<'start' | 'split'>(existing ? 'split' : 'start');
  const [titleError, setTitleError] = useState<string>();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const smaller = useSmallerGoals(userId, values.title, values.targetDate);
  // Smaller goals already added to an existing big goal, so a retry does not add them twice
  const added = useRef(new Set<string>());

  const save = async (split: boolean) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const built = split ? await smaller.build() : { goals: [] };
      if (!built) return;
      if ('error' in built) {
        setSubmitError(built.error);
        return;
      }
      const { goals } = built;
      let id: string;
      if (existing) {
        id = existing.id;
        for (const { key, goal } of goals) {
          if (added.current.has(key)) continue;
          await createGoal.mutateAsync({ ...goal, big_goal_id: id });
          added.current.add(key);
        }
      } else {
        const saved = await createBigGoal.mutateAsync({
          title: values.title.trim(),
          note: values.note.trim() || null,
          target_date: values.targetDate || null,
          goals: goals.map((g) => g.goal),
        });
        id = saved.id;
      }
      showToast({
        message:
          split && smaller.newTypes.length > 0
            ? 'Saved. Goals on new types wait for an admin to approve them.'
            : existing
              ? 'Smaller goals added'
              : 'Big goal added',
        severity: 'success',
      });
      onSaved(id, split);
    } catch (err) {
      setSubmitError(errorMessage(err, 'Could not save. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const next = () => {
    if (!values.title.trim()) {
      setTitleError('Name your big goal.');
      return;
    }
    if (how === 'keep') void save(false);
    else setStep('split');
  };

  const { count } = smaller;
  const primary =
    step === 'start'
      ? { label: how === 'split' ? 'Next: smaller goals' : 'Add to Today', onClick: next, disabled: false }
      : {
          label: count > 0 ? `Create with ${count} smaller ${count === 1 ? 'goal' : 'goals'}` : 'Add to Today',
          onClick: () => void save(true),
          disabled: smaller.loading || (!!existing && count === 0),
        };
  const backCloses = step === 'start' || !!existing;
  const back = () => (backCloses ? onClose() : setStep('start'));
  // Once something is filled in, Escape goes back a step and a click outside does nothing
  const [touched, setTouched] = useState(!!existing);
  const dismiss = (reason: 'backdropClick' | 'escapeKeyDown') => {
    if (submitting) return;
    if (!touched) onClose();
    else if (reason === 'escapeKeyDown') back();
  };

  return (
    <Dialog
      open
      onClose={(_, reason) => dismiss(reason)}
      onInput={() => setTouched(true)}
      fullScreen={!desktop}
      maxWidth={false}
      aria-label="Big goal"
      PaperProps={{
        ...{ 'data-tour': 'big-goal-form' },
        sx: {
          bgcolor: COLORS.bg,
          display: 'flex',
          flexDirection: 'column',
          ...(desktop ? { width: '100%', maxWidth: 560, height: 760, borderRadius: '28px' } : { borderRadius: 0 }),
        },
      }}
    >
      <Box
        component="header"
        sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1.5, pt: 'calc(20px + env(safe-area-inset-top, 0px))', height: 52, boxSizing: 'content-box', flexShrink: 0 }}
      >
        <IconButton aria-label={backCloses ? 'Close' : 'Back'} onClick={back} sx={{ width: 44, height: 44 }}>
          {backCloses ? <CloseIcon /> : <BackIcon />}
        </IconButton>
        <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
          Big goal
        </Typography>
        <Box sx={{ width: 44 }} />
      </Box>
      <Box
        data-tour={`big-goal-${step}`}
        sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2.5, pt: 2, pb: 3, width: '100%', maxWidth: 560, mx: 'auto', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 2, '& > *': { flexShrink: 0 } }}
      >
        {step === 'start' ? (
          <>
            <StepHeading title="What's the big goal?" desktop={desktop} />
            <BigGoalFields
              values={values}
              onChange={(patch) => {
                setValues((v) => ({ ...v, ...patch }));
                setTitleError(undefined);
              }}
              minDate={format(new Date(), 'yyyy-MM-dd')}
              error={titleError}
            />
            <HowChoice value={how} onChange={setHow} />
          </>
        ) : (
          <SmallerGoalsStep smaller={smaller} userId={userId} desktop={desktop} />
        )}
      </Box>
      <Box sx={{ flexShrink: 0, px: 2.5, pt: 1, pb: 'calc(28px + env(safe-area-inset-bottom, 0px))', width: '100%', maxWidth: 560, mx: 'auto', boxSizing: 'border-box' }}>
        <Button
          data-tour="big-goal-next"
          variant="contained"
          size="large"
          fullWidth
          onClick={primary.onClick}
          disabled={submitting || primary.disabled}
          startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {primary.label}
        </Button>
        {submitError && (
          <Typography role="alert" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.danger, mt: 1.5 }}>
            {submitError}
          </Typography>
        )}
      </Box>
    </Dialog>
  );
}
