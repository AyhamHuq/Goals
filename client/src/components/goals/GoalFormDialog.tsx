import React from 'react';
import { Box, Button, ButtonBase, CircularProgress, Dialog, IconButton, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { COLORS, FONTS, WAITING } from '../../theme/tokens';
import { useIsDesktop } from '../shell/shell';
import { BackIcon, CloseIcon } from '../shell/icons';
import GoalDetailsFields from './GoalDetailsFields';
import ProposeTypeForm from './ProposeTypeForm';
import { amountSummary, datesLabel, dayLabel, isOneMonth } from './workshop/draft';
import ReviewStep from './workshop/ReviewStep';
import ScheduleStep from './workshop/schedule/ScheduleStep';
import { scheduleWords } from './workshop/schedule/describe';
import StepHeading from './workshop/StepHeading';
import { ProgressBar, StepRail } from './workshop/StepProgress';
import TypeGrid from './workshop/TypeGrid';
import WhenFields from './workshop/WhenFields';
import BigGoalEntry from '../bigGoals/BigGoalEntry';
import { Workshop, WorkshopProps, useWorkshop } from './workshop/useWorkshop';

/** The pace line under the target (green or amber), and what else to know about it. */
function Notes({ workshop }: { workshop: Workshop }) {
  const { check, rate, overlap, outsideNote } = workshop;
  return (
    <Box
      aria-live="polite"
      sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, '&:empty': { display: 'none' } }}
    >
      {check && (
        <Typography
          data-tour="goal-check"
          sx={{
            p: '12px 14px',
            borderRadius: '14px',
            fontSize: 13,
            lineHeight: 1.45,
            bgcolor: check.tone === 'ok' ? COLORS.successTint.bg : WAITING.bg,
            color: check.tone === 'ok' ? COLORS.successTint.fg : WAITING.noticeFg,
          }}
        >
          {check.text}
        </Typography>
      )}
      {[rate, overlap, outsideNote].map(
        (note) =>
          note && (
            <Typography
              key={note}
              data-tour={note === overlap ? 'goal-overlap' : undefined}
              sx={{ fontSize: 13, lineHeight: 1.45, color: COLORS.muted }}
            >
              {note}
            </Typography>
          ),
      )}
    </Box>
  );
}

/** "600 pages, January 1 to March 31", with the years when the goal crosses one. */
function scheduleSubtitle(workshop: Workshop): string {
  const { type, draft, unit, range } = workshop;
  const day = range.start.slice(0, 4) === range.end.slice(0, 4) ? 'MMMM d' : 'MMMM d, yyyy';
  const dates = `${format(parseISO(range.start), day)} to ${format(parseISO(range.end), day)}`;
  return `${type && amountSummary(type, draft.details, unit)}, ${dates}`;
}

function StepBody({
  workshop,
  periodKey,
  desktop,
  onBigGoal,
}: {
  workshop: Workshop;
  periodKey: string;
  desktop: boolean;
  onBigGoal: WorkshopProps['onBigGoal'];
}) {
  const { view, type, draft, range, isEdit, headingRef, seasonName } = workshop;

  if (view === 'propose') {
    return (
      <>
        <StepHeading ref={headingRef} title="Propose a type" desktop={desktop} />
        <ProposeTypeForm
          draft={draft.proposal}
          onChange={workshop.setProposal}
          isAdmin={workshop.isAdmin}
          error={workshop.proposeError}
          showHeading={false}
        />
      </>
    );
  }
  if (workshop.categoriesLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress />
      </Box>
    );
  }
  if (view === 'what' || !type) {
    return (
      <>
        <StepHeading
          ref={headingRef}
          title="What are you working toward?"
          subtitle={onBigGoal ? 'Pick something to log, or start from a bigger goal.' : 'Pick something to log.'}
          desktop={desktop}
        />
        {onBigGoal && <BigGoalEntry onClick={onBigGoal} />}
        <TypeGrid
          desktop={desktop}
          types={workshop.categories}
          selectedId={draft.selection.kind === 'existing' ? draft.selection.id : undefined}
          proposed={workshop.proposedType}
          proposedSelected={draft.selection.kind === 'proposed'}
          onPick={workshop.pickType}
          onPickProposed={workshop.pickProposed}
          onPropose={isEdit ? undefined : () => workshop.goTo('propose')}
        />
      </>
    );
  }
  if (view === 'schedule' && workshop.plan) {
    return (
      <>
        <StepHeading
          ref={headingRef}
          title="How do you want to get there?"
          subtitle={desktop ? undefined : scheduleSubtitle(workshop)}
          desktop={desktop}
        />
        <ScheduleStep
          goal={workshop.plan}
          draft={draft.schedule}
          unit={workshop.unit}
          toBase={workshop.toBase}
          average={workshop.average}
          error={workshop.scheduleError}
          desktop={desktop}
          onChange={workshop.patchSchedule}
        />
      </>
    );
  }
  if (view === 'review') {
    return (
      <>
        <StepHeading
          ref={headingRef}
          title="Here's your plan"
          subtitle="Change anything now, or later from the goal."
          desktop={desktop}
        />
        <ReviewStep
          type={type}
          details={draft.details}
          unit={workshop.unit}
          range={range}
          seasonName={seasonName}
          plan={workshop.plan}
          note={workshop.outsideNote}
          approvalText={workshop.approvalText}
          onTitle={(title) => workshop.patchDetails({ title })}
          onChangeWhat={() => workshop.goTo('what')}
          onChangeAmount={() => workshop.goTo('amount')}
          onChangeSchedule={() => workshop.goTo('schedule')}
        />
      </>
    );
  }
  const month = isOneMonth(draft.when.kind);
  const endLabel = range.end
    ? dayLabel(range.end, range.end.slice(0, 4) !== range.start.slice(0, 4))
    : 'the end';
  return (
    <>
      <StepHeading ref={headingRef} title="How much, and by when?" desktop={desktop} />
      <GoalDetailsFields
        desktop={desktop}
        type={type}
        form={draft.details}
        onChange={workshop.patchDetails}
        onChangeType={() => workshop.goTo('what')}
        when={
          <WhenFields
            draft={draft}
            periodKey={periodKey}
            today={workshop.today}
            seasons={workshop.seasons}
            onChange={workshop.patchWhen}
            error={workshop.errors.dates}
          />
        }
        totalLabel={
          month
            ? `Target for ${format(parseISO(range.start), 'MMMM')}`
            : seasonName
              ? `Target for ${seasonName}`
              : `Target by ${endLabel}`
        }
        endLabel={endLabel}
        notes={<Notes workshop={workshop} />}
        showName={month}
        canAddUnit={!isEdit && !type.isNew}
        errors={workshop.errors}
        approvalText={workshop.approvalText}
      />
    </>
  );
}

/** New goal, and editing one: what, how much and by when, then a review for anything but a month. */
export default function GoalFormDialog(props: WorkshopProps) {
  const { open, onClose, goal, periodKey, onBigGoal } = props;
  const isDesktop = useIsDesktop();
  const workshop = useWorkshop(props);
  const { view, type, draft, range, plan, submitting, primary, secondary, backCloses, back } = workshop;
  const title = goal ? 'Edit goal' : 'New goal';
  const step = view === 'propose' ? 'what' : view;

  const errorAlert = workshop.submitError && (
    <Typography role="alert" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.danger, mt: 1.5 }}>
      {workshop.submitError}
    </Typography>
  );
  const cta = primary && (
    <Button
      data-tour="goal-next"
      variant="contained"
      size="large"
      fullWidth={!isDesktop}
      onClick={primary.onClick}
      disabled={submitting}
      startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : undefined}
    >
      {primary.label}
    </Button>
  );
  const link = secondary && (
    <ButtonBase
      onClick={secondary.onClick}
      disabled={submitting}
      sx={{ minHeight: 44, px: 2, borderRadius: '22px', fontSize: 14, fontWeight: 600, fontFamily: FONTS.body, '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}` } }}
    >
      {secondary.label}
    </ButtonBase>
  );
  const body = <StepBody workshop={workshop} periodKey={periodKey} desktop={isDesktop} onBigGoal={onBigGoal} />;

  // ── Phone: a full-screen flow ──────────────────────────────────────────────
  if (!isDesktop) {
    return (
      <Dialog
        open={open}
        onClose={(_, reason) => workshop.dismiss(reason)}
        fullScreen
        aria-label={title}
        PaperProps={{
          ...{ 'data-tour': 'goal-form' },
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
            pt: 'calc(20px + env(safe-area-inset-top, 0px))',
            height: 52,
            boxSizing: 'content-box',
            flexShrink: 0,
          }}
        >
          <IconButton
            aria-label={backCloses ? 'Close' : 'Back'}
            onClick={back}
            sx={{ width: 44, height: 44 }}
          >
            {backCloses ? <CloseIcon /> : <BackIcon />}
          </IconButton>
          <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
            {title}
          </Typography>
          <Box sx={{ width: 44 }} />
        </Box>
        <ProgressBar step={step} />
        {/* Each step starts at its top, not where the last one was scrolled to */}
        <Box
          key={view}
          data-tour={`goal-${view}`}
          sx={{
            flex: 1,
            overflowY: 'auto',
            px: 2.5,
            pt: 2.5,
            pb: 3,
            maxWidth: 560,
            width: '100%',
            mx: 'auto',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            '& > *': { flexShrink: 0 },
          }}
        >
          {body}
        </Box>
        {primary && (
          <Box sx={{ flexShrink: 0, px: 2.5, pt: 1, pb: 'calc(28px + env(safe-area-inset-bottom, 0px))' }}>
            <Box sx={{ maxWidth: 520, mx: 'auto' }}>
              {cta}
              {link && <Box sx={{ display: 'flex', justifyContent: 'center', mt: 0.5, mb: -1.5 }}>{link}</Box>}
              {errorAlert}
            </Box>
          </Box>
        )}
      </Dialog>
    );
  }

  // ── Desktop: the steps beside the current one ──────────────────────────────
  const amount = type ? amountSummary(type, draft.details, workshop.unit) : null;
  return (
    <Dialog
      open={open}
      onClose={(_, reason) => workshop.dismiss(reason)}
      maxWidth={false}
      aria-label={title}
      PaperProps={{
        ...{ 'data-tour': 'goal-form' },
        sx: {
          width: '100%',
          maxWidth: 920,
          height: 760,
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
          py: 2,
          borderBottom: `1px solid ${COLORS.border}`,
        }}
      >
        <Typography
          component="h1"
          sx={{ fontFamily: FONTS.display, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}
        >
          {title}
        </Typography>
        <IconButton aria-label="Close" onClick={onClose} sx={{ width: 44, height: 44 }}>
          <CloseIcon size={20} />
        </IconButton>
      </Box>

      {/* The header and footer stay put; the step scrolls when it outgrows the window */}
      <Box sx={{ display: 'flex', flex: '1 1 auto', minHeight: 0 }}>
        <StepRail
          step={step}
          reached={workshop.reached}
          onStep={workshop.goTo}
          summaries={{
            what: [type?.name ?? null],
            amount: [amount, amount && range.end ? datesLabel(range.start, range.end) : null],
            schedule: [workshop.reached > 1 && plan ? scheduleWords(plan, workshop.unit).name : null],
          }}
        />
        <Box
          key={view}
          data-testid="new-goal-body"
          data-tour={`goal-${view}`}
          sx={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto', p: 3, boxSizing: 'border-box' }}
        >
          {/* The schedule sits its curve and Advanced side by side */}
          <Box sx={{ maxWidth: view === 'schedule' ? 'none' : 560, display: 'flex', flexDirection: 'column', gap: 2.25 }}>
            {body}
            {errorAlert}
          </Box>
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
        {link}
        <Button variant="outlined" size="large" onClick={back} disabled={submitting}>
          {backCloses ? 'Cancel' : 'Back'}
        </Button>
        {cta}
      </Box>
    </Dialog>
  );
}
