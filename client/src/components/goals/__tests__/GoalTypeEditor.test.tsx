import React, { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CategoryUnit } from '../../../types';
import GoalTypeEditor from '../GoalTypeEditor';
import { TypeDraft, draftEdits, makeDraft } from '../typeDraft';

const unit = (id: string, name: string, to_base: number | null, is_main = false): CategoryUnit => ({
  id,
  name,
  to_base,
  is_main,
  sort_order: 0,
});

const swimming = () =>
  makeDraft({
    name: 'Swimming',
    icon: 'wave',
    goal_type: 'accumulation',
    units: [unit('u1', 'laps', 1, true), unit('u2', 'meters', 0.04)],
  });

/** Holds the draft like a parent form would, and reports it on every change. */
function Harness({
  onDraft,
  kindEditable,
}: {
  onDraft: (d: TypeDraft) => void;
  kindEditable?: boolean;
}) {
  const [draft, setDraft] = useState(swimming);
  return (
    <GoalTypeEditor
      draft={draft}
      kindEditable={kindEditable}
      onChange={(d) => {
        setDraft(d);
        onDraft(d);
      }}
    />
  );
}

describe('GoalTypeEditor', () => {
  it('shows the name, the main unit and each rate in its own words', () => {
    render(<Harness onDraft={vi.fn()} />);
    expect(screen.getByLabelText('Name')).toHaveValue('Swimming');
    expect(screen.getByText('Main unit')).toBeInTheDocument();
    expect(screen.getByText('1 laps =')).toBeInTheDocument();
    expect(screen.getByLabelText('How many meters in 1 laps')).toHaveValue('25');
  });

  it('shows "was 25" once the rate is edited, and reports the new stored rate', async () => {
    const original = swimming();
    let latest = original;
    render(<Harness onDraft={(d) => (latest = d)} />);
    expect(screen.queryByText(/^was/)).not.toBeInTheDocument();

    const input = screen.getByLabelText('How many meters in 1 laps');
    await userEvent.clear(input);
    await userEvent.type(input, '50');

    expect(screen.getByText('was 25')).toBeInTheDocument();
    expect(draftEdits(original, latest).edits.units).toEqual([{ id: 'u2', to_base: 0.02 }]);
  });

  it('changes the icon', async () => {
    let latest = swimming();
    render(<Harness onDraft={(d) => (latest = d)} />);
    expect(screen.queryByRole('radiogroup', { name: 'Icon' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change icon' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Activity' }));
    expect(latest.icon).toBe('pulse');
  });

  it('adds a unit with a name and rate, and removes it again', async () => {
    const original = swimming();
    let latest = original;
    render(<Harness onDraft={(d) => (latest = d)} />);

    await userEvent.click(screen.getByRole('button', { name: '+ Add unit' }));
    await userEvent.type(screen.getByLabelText('Unit name'), 'km');
    await userEvent.type(screen.getByLabelText('How many km in 1 laps'), '0.025');
    expect(draftEdits(original, latest).edits.add_units).toEqual([{ name: 'km', to_base: 40 }]);

    await userEvent.click(screen.getByRole('button', { name: 'Remove km' }));
    expect(screen.queryByLabelText('Unit name')).not.toBeInTheDocument();
  });

  it('cannot remove or rename a unit that already exists', () => {
    render(<Harness onDraft={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Unit name')).not.toBeInTheDocument();
  });

  it('reads the rate the other way round on Swap, keeping the same stored rate', async () => {
    const original = swimming();
    let latest = original;
    render(<Harness onDraft={(d) => (latest = d)} />);
    await userEvent.click(screen.getByRole('button', { name: 'Read this the other way round' }));
    expect(screen.getByText('1 meters =')).toBeInTheDocument();
    expect(screen.getByLabelText('How many laps in 1 meters')).toHaveValue('0.04');
    expect(draftEdits(original, latest).changed).toBe(false);
  });

  it('lets the tracking kind change only when allowed', async () => {
    const { unmount } = render(<Harness onDraft={vi.fn()} />);
    expect(screen.queryByRole('tab', { name: 'Latest reading' })).not.toBeInTheDocument();
    expect(screen.getByText('Running total')).toBeInTheDocument();
    unmount();

    let latest = swimming();
    render(<Harness kindEditable onDraft={(d) => (latest = d)} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Latest reading' }));
    expect(latest.goal_type).toBe('measurement');
  });
});
