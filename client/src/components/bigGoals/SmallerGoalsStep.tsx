import React from 'react';
import { Box } from '@mui/material';
import { format, parseISO } from 'date-fns';
import StepHeading from '../goals/workshop/StepHeading';
import { ApprovalNotice } from '../goals/GoalDetailsFields';
import { DashedButton } from '../goals/fields';
import GoalFormDialog from '../goals/GoalFormDialog';
import SuggestionCard from './SuggestionCard';
import type { OwnGoal, SmallerGoals } from './useSmallerGoals';
import { formatShortDate } from '../../utils/dates';
import { unitFor } from '../../utils/units';

const PER = { total: '', daily: 'a day', weekly: 'a week' } as const;

/** "Fitness, 90 minutes a week" */
function ownDetail({ typeName, payload }: OwnGoal): string {
  const { target_value, unit, frequency_type } = payload;
  return [`${typeName}, ${target_value} ${unitFor(target_value, unit)}`, PER[frequency_type]].filter(Boolean).join(' ');
}

/** "Running and 5K time are new types for your group. ..." */
function newTypesText(names: string[]): string {
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const are = names.length === 1 ? 'is a new type' : 'are new types';
  return `${list} ${are} for your group. You can start logging once an admin approves.`;
}

/** "What would get you there?": the suggestions for this big goal, and the person's own. */
export default function SmallerGoalsStep({
  smaller,
  userId,
  desktop,
}: {
  smaller: SmallerGoals;
  userId: string;
  desktop: boolean;
}) {
  const { breakdown, rows, own, dates } = smaller;
  const until = formatShortDate(dates.end);
  return (
    <>
      <StepHeading
        title="What would get you there?"
        subtitle={
          breakdown
            ? `Ideas for ${breakdown.about}, from now to ${until}. Keep the ones you want and change any number.`
            : 'Add the smaller goals you would log along the way.'
        }
        desktop={desktop}
      />
      {rows.map((row) => {
        const { suggestion, typeName, icon, unit } = row.resolved;
        const reading = suggestion.goalType === 'measurement';
        const cadence = reading
          ? 'latest reading'
          : suggestion.frequency === 'daily'
            ? 'every day'
            : suggestion.frequency === 'weekly'
              ? 'every week'
              : `by ${until}`;
        return (
          <SuggestionCard
            key={suggestion.key}
            icon={icon}
            heading={suggestion.heading}
            detail={`${typeName}, ${cadence}`}
            checked={row.checked}
            onToggle={() => smaller.toggle(suggestion.key)}
            numbers={{
              reading,
              unit,
              per: PER[suggestion.frequency],
              values: row.values,
              onChange: (patch) => smaller.change(suggestion.key, patch),
            }}
            error={row.error}
          />
        );
      })}
      {own.map((goal) => (
        <SuggestionCard
          key={goal.key}
          icon={goal.icon}
          heading={goal.name}
          detail={ownDetail(goal)}
          checked={goal.checked}
          onToggle={() => smaller.toggle(goal.key)}
        />
      ))}
      <Box>
        <DashedButton onClick={() => smaller.setAdding(true)}>+ Add your own</DashedButton>
      </Box>
      {smaller.newTypes.length > 0 && <ApprovalNotice>{newTypesText(smaller.newTypes)}</ApprovalNotice>}
      {smaller.adding && (
        <GoalFormDialog
          open
          onClose={() => smaller.setAdding(false)}
          userId={userId}
          periodKey={format(parseISO(dates.start), 'yyyy-MM')}
          prefill={{ end: dates.end }}
          collect={smaller.addOwn}
        />
      )}
    </>
  );
}
