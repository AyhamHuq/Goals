import React from 'react';
import { Field, TextInput } from '../goals/fields';

export interface BigGoalValues {
  title: string;
  note: string;
  /** YYYY-MM-DD, or '' */
  targetDate: string;
}

/** Name, why and by when: asked when a big goal is made and when it is edited. */
export default function BigGoalFields({
  values,
  onChange,
  minDate,
  error,
}: {
  values: BigGoalValues;
  onChange: (patch: Partial<BigGoalValues>) => void;
  /** The earliest "by when" offered; an existing big goal may already be past its date */
  minDate?: string;
  error?: string;
}) {
  return (
    <>
      <Field label="Goal" error={error}>
        <TextInput
          data-tour="big-goal-name"
          value={values.title}
          maxLength={120}
          onChange={(e) => onChange({ title: e.target.value })}
          sx={{ width: '100%' }}
        />
      </Field>
      <Field label="Why it matters to you (optional)">
        <TextInput
          value={values.note}
          maxLength={300}
          onChange={(e) => onChange({ note: e.target.value })}
          sx={{ width: '100%' }}
        />
      </Field>
      <Field label="By when (optional)">
        <TextInput
          type="date"
          value={values.targetDate}
          min={minDate}
          onChange={(e) => onChange({ targetDate: e.target.value })}
          sx={{ width: '100%' }}
        />
      </Field>
    </>
  );
}
