import React from 'react';
import { changeEntry, makeGoal as baseGoal, makeWeightGoal } from '../../../test/makeGoal';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GoalCard from '../GoalCard';
import type { GoalWithProgress } from '../../../types';

// The log sheet (opened by the Log button) is not the focus of these tests
vi.mock('../../progress/ProgressLogDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="progress-log-dialog" /> : null),
}));

function makeGoal(overrides: Partial<GoalWithProgress & { id: string }> = {}): GoalWithProgress & {
  id: string;
} {
  return baseGoal({
    id: 'goal-1',
    user_id: 'user-1',
    category_id: null,
    period_key: '2026-11',
    title: 'Read more books',
    category: null,
    target_value: 4,
    unit: 'books',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
    status_reason: null,
    status_note: null,
    status_decided_by: null,
    status_decided_at: null,
    current_value: 2,
    expected_value: null,
    percentage: 50,
    on_track: null,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...overrides,
  });
}

function renderCard(goal: GoalWithProgress & { id: string }, props: Partial<React.ComponentProps<typeof GoalCard>> = {}) {
  const onOpen = vi.fn();
  const utils = render(<GoalCard goal={goal} day="2026-11-17" onOpen={onOpen} isToday {...props} />);
  return { ...utils, onOpen };
}

describe('GoalCard', () => {
  describe('content', () => {
    it('shows the title and the category above it', () => {
      renderCard(makeGoal({ title: 'Read 300 pages', category: { id: 'c1', name: 'Quran', units: [] } }));
      expect(screen.getByText('Read 300 pages')).toBeInTheDocument();
      expect(screen.getByText('Quran')).toBeInTheDocument();
    });

    it('falls back to the monthly label when the goal has no title', () => {
      renderCard(makeGoal({ title: '' }));
      expect(screen.getByText('4 books/month')).toBeInTheDocument();
    });

    it('shows the value against the monthly target', () => {
      renderCard(makeGoal({ current_value: 2, target_value: 4 }));
      expect(screen.getByText('2')).toBeInTheDocument();
      expect(screen.getByText('/ 4 books')).toBeInTheDocument();
    });

    it('marks daily and weekly targets as approximate', () => {
      renderCard(makeGoal({ frequency_type: 'daily', target_value: 30, unit: 'pages', current_value: 120 }));
      expect(screen.getByText('/ ~900 pages')).toBeInTheDocument();
    });

    it('says what was logged on the selected day', () => {
      renderCard(makeGoal());
      expect(screen.getByText('Nothing logged today')).toBeInTheDocument();
    });
  });

  describe('pace', () => {
    it('shows how far ahead of pace the goal is', () => {
      renderCard(makeGoal({ target_value: 300, unit: 'pages', current_value: 182, expected_value: 170, on_track: true }));
      expect(screen.getByText('12 pages ahead of pace')).toBeInTheDocument();
    });

    it('shows how far behind it is', () => {
      renderCard(makeGoal({ target_value: 300, unit: 'pages', current_value: 100, expected_value: 170, on_track: false }));
      expect(screen.getByText('70 pages behind pace')).toBeInTheDocument();
    });

    it('draws the pace tick only when the goal has a pace', () => {
      const { rerender } = renderCard(makeGoal({ expected_value: 2, on_track: true }));
      expect(screen.getByTitle('Where you should be today')).toBeInTheDocument();
      rerender(<GoalCard goal={makeGoal()} day="2026-11-17" onOpen={vi.fn()} isToday />);
      expect(screen.queryByTitle('Where you should be today')).not.toBeInTheDocument();
      expect(screen.queryByText(/pace/)).not.toBeInTheDocument();
    });

    it('uses the short form on desktop', () => {
      renderCard(makeGoal({ target_value: 300, unit: 'pages', current_value: 182, expected_value: 170, on_track: true }), {
        variant: 'desktop',
      });
      expect(screen.getByText('12 pages ahead')).toBeInTheDocument();
    });
  });

  describe('logging', () => {
    it('has a Log button named after the goal', () => {
      renderCard(makeGoal());
      expect(screen.getByRole('button', { name: 'Log progress for Read more books' })).toBeInTheDocument();
    });

    it('names it for measurements on measurement goals', () => {
      renderCard(makeGoal({ goal_type: 'measurement', start_value: 192, target_value: 185, unit: 'lbs', current_value: 190 }));
      expect(screen.getByRole('button', { name: /log measurement/i })).toBeInTheDocument();
    });

    it('opens the log sheet without opening the goal', async () => {
      const { onOpen } = renderCard(makeGoal());
      await userEvent.click(screen.getByRole('button', { name: /log progress/i }));
      expect(screen.getByTestId('progress-log-dialog')).toBeInTheDocument();
      expect(onOpen).not.toHaveBeenCalled();
    });

    it('has no Log button when read-only', () => {
      renderCard(makeGoal(), { readOnly: true });
      expect(screen.queryByRole('button', { name: /log progress/i })).not.toBeInTheDocument();
    });
  });

  describe('opening the goal', () => {
    it('opens from the title button', async () => {
      const { onOpen } = renderCard(makeGoal());
      await userEvent.click(screen.getByRole('button', { name: 'Read more books' }));
      expect(onOpen).toHaveBeenCalledWith('goal-1');
    });

    it('opens when the card itself is clicked', () => {
      const { container, onOpen } = renderCard(makeGoal());
      fireEvent.click(container.querySelector('.MuiCard-root') as HTMLElement);
      expect(onOpen).toHaveBeenCalledWith('goal-1');
    });

    it('marks the selected card', () => {
      renderCard(makeGoal(), { selected: true, variant: 'desktop' });
      expect(screen.getByRole('button', { name: 'Read more books' })).toHaveAttribute('aria-pressed', 'true');
    });
  });

  describe('waiting for approval', () => {
    const waiting = (overrides: Partial<GoalWithProgress & { id: string }> = {}) =>
      makeGoal({
        title: 'Swim 40 laps',
        unit: 'laps',
        target_value: 40,
        current_value: 0,
        percentage: 0,
        category: { id: 'c-swim', name: 'Swimming', units: [] },
        status: 'pending',
        status_reason: 'new_type',
        ...overrides,
      });

    it('says which type is new and that an admin is reviewing it', () => {
      renderCard(waiting());
      expect(screen.getByText('Swimming · new type')).toBeInTheDocument();
      expect(screen.getByText('Swim 40 laps')).toBeInTheDocument();
      expect(screen.getByText('Waiting')).toBeInTheDocument();
      expect(screen.getByText("An admin is reviewing Swimming. You can log once it's approved.")).toBeInTheDocument();
    });

    it('names the unit when only the unit is new', () => {
      renderCard(waiting({ category: { id: 'c-read', name: 'Reading', units: [] }, unit: 'hizb', status_reason: 'new_unit' }));
      expect(screen.getByText('Reading · hizb (new unit)')).toBeInTheDocument();
      expect(screen.getByText("An admin is reviewing hizb. You can log once it's approved.")).toBeInTheDocument();
    });

    it('locks logging: the Log button is disabled and there is no other Log', async () => {
      renderCard(waiting());
      const log = screen.getByRole('button', { name: 'Logging opens after approval' });
      expect(log).toBeDisabled();

      expect(screen.queryByTestId('progress-log-dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /log progress/i })).not.toBeInTheDocument();
    });

    it('shows no pace figures or tick', () => {
      renderCard(waiting({ expected_value: 5, on_track: false }));
      expect(screen.queryByTitle('Where you should be today')).not.toBeInTheDocument();
      expect(screen.queryByText(/behind pace/)).not.toBeInTheDocument();
      expect(screen.queryByText('Nothing logged today')).not.toBeInTheDocument();
    });

    it('still opens the goal', async () => {
      const { onOpen } = renderCard(waiting());
      await userEvent.click(screen.getByRole('button', { name: /Swim 40 laps/ }));
      expect(onOpen).toHaveBeenCalledWith('goal-1');
    });

    it('uses the longer pill on desktop', () => {
      renderCard(waiting(), { variant: 'desktop' });
      expect(screen.getByText('Waiting for approval')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Logging opens after approval' })).toBeDisabled();
    });
  });

  describe('not approved', () => {
    const rejected = (overrides: Partial<GoalWithProgress & { id: string }> = {}) =>
      makeGoal({
        title: 'Read 4 books',
        unit: 'books',
        category: { id: 'c-read', name: 'Reading', units: [] },
        status: 'rejected',
        status_reason: 'new_unit',
        status_note: 'Books vary too much in length to convert to pages. Could you track pages instead?',
        status_decided_by: 'Omar',
        status_decided_at: new Date().toISOString(),
        ...overrides,
      });

    it('shows the pill, what was refused and the admin\'s note with who said it', () => {
      renderCard(rejected());
      expect(screen.getByText('Reading · books (new unit)')).toBeInTheDocument();
      expect(screen.getByText('Not approved')).toBeInTheDocument();
      expect(screen.getByText(/Books vary too much in length/)).toBeInTheDocument();
      expect(screen.getByText('Omar, admin · today')).toBeInTheDocument();
    });

    it('says so when there is no note', () => {
      renderCard(rejected({ status_note: null }));
      expect(screen.getByText("Omar, admin didn't approve this.")).toBeInTheDocument();
      expect(document.querySelector('blockquote')).toBeNull();
    });

    it('offers Move to a type and Delete goal on a phone', async () => {
      const onMove = vi.fn();
      const onDelete = vi.fn();
      const { onOpen } = renderCard(rejected(), { onMove, onDelete });
      await userEvent.click(screen.getByRole('button', { name: 'Move to a type' }));
      expect(onMove).toHaveBeenCalledWith('goal-1');
      await userEvent.click(screen.getByRole('button', { name: 'Delete goal' }));
      expect(onDelete).toHaveBeenCalledWith('goal-1');
      expect(onOpen).not.toHaveBeenCalled();
    });

    it('has no Log button, pace or figures', () => {
      renderCard(rejected());
      expect(screen.queryByRole('button', { name: /log/i })).not.toBeInTheDocument();
      expect(screen.queryByTitle('Where you should be today')).not.toBeInTheDocument();
    });

    it('on desktop leaves Move and Delete to the side panel', () => {
      renderCard(rejected(), { variant: 'desktop', selected: true });
      expect(screen.getByText('Choose an approved type to keep this goal, or delete it.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Move to a type' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Delete goal' })).not.toBeInTheDocument();
    });

    it('hides Move and Delete from someone else looking at the goal', () => {
      renderCard(rejected(), { readOnly: true, onMove: vi.fn(), onDelete: vi.fn() });
      expect(screen.queryByRole('button', { name: 'Move to a type' })).not.toBeInTheDocument();
    });
  });
});

describe('GoalCard for a longer goal', () => {
  const long = (overrides: Partial<GoalWithProgress & { id: string }> = {}) =>
    makeGoal({
      title: 'Read the whole Quran',
      category: { id: 'c1', name: 'Quran', units: [] },
      start_date: '2026-10-01',
      end_date: '2026-12-29',
      target_value: 600,
      unit: 'pages',
      current_value: 354,
      expected_value: 348,
      on_track: true,
      month: { planned: 187, done: 73, percentage: 39 },
      ...overrides,
    });

  it.each(['mobile', 'desktop'] as const)('says which day it is and this month\'s share (%s)', (variant) => {
    renderCard(long(), { variant });
    expect(screen.getByText('Quran · day 48 of 90')).toBeInTheDocument();
    expect(screen.getByText('November: 73 of 187')).toBeInTheDocument();
  });

  it('words a reading goal\'s month as a plan', () => {
    renderCard(long({ goal_type: 'measurement', unit: 'lbs', start_value: 158, target_value: 150, current_value: 154, expected_value: 155, month: { planned: 155.2, done: 154, percentage: 90 } }));
    expect(screen.getByText('Plan for November: 155.2 lbs')).toBeInTheDocument();
  });

  it('names itself by its end date without a title', () => {
    renderCard(long({ title: '' }));
    expect(screen.getByText('600 pages by Dec 29')).toBeInTheDocument();
  });

  it('cannot be logged for a day outside its dates', () => {
    renderCard(long({ end_date: '2026-11-10' }));
    expect(screen.queryByRole('button', { name: /log progress/i })).not.toBeInTheDocument();
  });
});

describe('GoalCard on a season', () => {
  const season = (over: Partial<GoalWithProgress> = {}) =>
    makeGoal({
      start_date: '2027-02-08',
      end_date: '2027-03-08',
      period_key: '2027-02',
      season: { id: 's', name: 'Ramadan 2027' },
      month: { planned: 200, done: 30, percentage: 15 },
      category: { id: 'c1', name: 'Arabic Learning', units: [] },
      ...over,
    });

  it('names the season above the title and says which day of it this is', () => {
    renderCard(season(), { day: '2027-02-10' });
    expect(screen.getByText('Arabic Learning · Ramadan')).toBeInTheDocument();
    expect(screen.getByText('Day 3 of 29')).toBeInTheDocument();
    expect(screen.queryByText(/^February:/)).not.toBeInTheDocument();
  });

  it('does the same on desktop', () => {
    renderCard(season(), { day: '2027-02-10', variant: 'desktop' });
    expect(screen.getByText('Day 3 of 29')).toBeInTheDocument();
  });
});

describe('GoalCard with a schedule', () => {
  const schedule = { front_load: 0, weekdays: [1, 4], month_amounts: null, days_off: [], phases: [] };

  it('says it is a rest day, when the next one is, and still logs', () => {
    // Mondays and Thursdays; 2026-11-18 is a Wednesday
    renderCard(makeGoal({ schedule, expected_value: 3, on_track: false }), { day: '2026-11-18' });
    expect(screen.getByText('Rest day')).toBeInTheDocument();
    expect(screen.getByText('Next: Thursday')).toBeInTheDocument();
    expect(screen.queryByText(/behind/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /log/i })).toBeEnabled();
  });

  it('heads for the end of the part a goal that changes direction is in', () => {
    const goal = makeGoal({
      start_date: '2027-01-01',
      end_date: '2027-07-31',
      category: { id: 'c1', name: 'Weight', units: [] },
      goal_type: 'measurement',
      unit: 'lbs',
      start_value: 158,
      target_value: 160,
      current_value: 154.1,
      expected_value: 154.4,
      on_track: true,
      schedule: { ...schedule, weekdays: null, phases: [{ until: '2027-03-31', reading: 150 }] },
    });
    renderCard(goal, { day: '2027-02-10' });
    expect(screen.getByText('Weight · until Mar 31')).toBeInTheDocument();
    expect(screen.getByText('/ 150 lbs')).toBeInTheDocument();
    expect(screen.getByText('First part, day 41 of 90')).toBeInTheDocument();
  });
});

describe('GoalCard of a smaller goal', () => {
  const category = { id: 'c1', name: 'Running', units: [] };

  it('names its big goal, cut short when long', () => {
    const { unmount } = renderCard(makeGoal({ category, big_goal: { id: 'b1', title: 'Sub-20 5K' } }));
    expect(screen.getByText('Running · Sub-20 5K')).toBeInTheDocument();
    unmount();
    renderCard(makeGoal({ category, big_goal: { id: 'b1', title: 'Run a sub-20 5K before the summer' } }));
    expect(screen.getByText('Running · Run a sub-20 5K before…')).toBeInTheDocument();
  });

  it("leaves it out on the big goal's own page", () => {
    renderCard(makeGoal({ category, big_goal: { id: 'b1', title: 'Sub-20 5K' } }), { hideBigGoal: true });
    expect(screen.getByText('Running')).toBeInTheDocument();
  });
});

describe('a weight goal logged in calories', () => {
  it('shows the weight in pounds, the pace in calories and what the day asks for', () => {
    renderCard(makeWeightGoal(), { day: '2027-01-04' });
    expect(screen.getByText('179.7')).toBeInTheDocument();
    expect(screen.getByText('/ 176.6 pounds')).toBeInTheDocument();
    expect(screen.getByText('485 calories behind pace')).toBeInTheDocument();
    expect(screen.getByText('Plan today: 384 calories down')).toBeInTheDocument();
  });

  it('shows what was logged today', () => {
    renderCard(makeWeightGoal({ day_entries: [changeEntry(-500)] }), { day: '2027-01-04' });
    expect(screen.getByText('Today: 500 calories down (plan 384)')).toBeInTheDocument();
  });
});

describe('GoalCard on a day ahead', () => {
  const pages = () =>
    makeGoal({ target_value: 300, unit: 'pages', current_value: 100, expected_value: 200, percentage: 33, on_track: false });

  it('shows what the day asks for, without calling the goal behind, and can be logged ahead', () => {
    renderCard(pages(), { day: '2026-11-20', isToday: false, future: true });
    expect(screen.getByText('Plan for this day: 10 pages')).toBeInTheDocument();
    expect(screen.getByText('100 pages to be on pace')).toBeInTheDocument();
    expect(screen.queryByText(/behind/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log progress for Read more books' })).toBeInTheDocument();
  });

  it('shows the plan on a desktop card too', () => {
    renderCard(pages(), { day: '2026-11-20', isToday: false, future: true, variant: 'desktop' });
    expect(screen.getByText('Plan for this day: 10 pages')).toBeInTheDocument();
  });
});
