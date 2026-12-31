import React from 'react';
import { makeGoal as baseGoal } from '../../../test/makeGoal';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { GoalWithProgress, PersonalDashboardResponse } from '../../../types';

const useDayCompletions = vi.fn();
vi.mock('../../../hooks/useDailyCompletions', () => ({
  useDayCompletions: (...args: unknown[]) => useDayCompletions(...args),
}));

import WeekStrip from '../WeekStrip';
import { MonthSummaryCard, MonthSummaryTiles } from '../MonthSummary';
import ChallengeCard from '../ChallengeCard';

function goal(overrides: Partial<GoalWithProgress>): GoalWithProgress {
  return baseGoal({
    id: 'g',
    user_id: 'u1',
    category_id: null,
    period_key: '2026-11',
    title: 'Goal',
    category: null,
    target_value: 300,
    unit: 'pages',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
    status_reason: null,
    status_note: null,
    status_decided_by: null,
    status_decided_at: null,
    current_value: 100,
    expected_value: 170,
    percentage: 33,
    on_track: false,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...overrides,
  });
}

function dashboard(overrides: Partial<PersonalDashboardResponse> = {}): PersonalDashboardResponse {
  return {
    period_key: '2026-11',
    days_in_month: 30,
    days_elapsed: 17,
    weeks_elapsed: 2.43,
    streak: 12,
    day_completed: false,
    selected_day: '2026-11-17',
    goals: [goal({ id: 'a', on_track: true, current_value: 182, percentage: 61 }), goal({ id: 'b' }), goal({ id: 'c', percentage: 100 })],
    upcoming: [],
    ended: [],
    active_challenge: {
      id: 'ch1',
      end_date: '2026-11-23',
      days_remaining: 6,
      total_days: 21,
      status: 'active',
      gift_card_name: 'Bookshop',
      gift_card_amount: '25',
      leader_id: 'u2',
      leader_name: 'Layla',
      leader_set_by_name: null,
      leader_set_at: null,
    },
    ...overrides,
  };
}

beforeEach(() => {
  useDayCompletions.mockReset();
  useDayCompletions.mockReturnValue({ data: ['2026-11-15', '2026-11-16'] });
});

describe('WeekStrip', () => {
  it('asks for completions across the shown week', () => {
    render(<WeekStrip userId="u1" selectedDay="2026-11-17" today="2026-11-17" onSelect={vi.fn()} />);
    expect(useDayCompletions).toHaveBeenCalledWith('u1', '2026-11-15', '2026-11-21');
  });

  it('labels closed-out days and marks the selected day', () => {
    render(<WeekStrip userId="u1" selectedDay="2026-11-17" today="2026-11-17" onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Sunday, November 15, closed out' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tuesday, November 17' })).toHaveAttribute('aria-current', 'date');
  });

  it('picks a day after today', async () => {
    const onSelect = vi.fn();
    render(<WeekStrip userId="u1" selectedDay="2026-11-17" today="2026-11-17" onSelect={onSelect} />);
    await userEvent.click(screen.getByRole('button', { name: 'Wednesday, November 18' }));
    expect(onSelect).toHaveBeenCalledWith('2026-11-18');
  });

  it('moves a week at a time, back and forward past today', async () => {
    const onSelect = vi.fn();
    const { rerender } = render(<WeekStrip userId="u1" selectedDay="2026-11-17" today="2026-11-17" onSelect={onSelect} />);
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(onSelect).toHaveBeenLastCalledWith('2026-11-24');
    await userEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(onSelect).toHaveBeenLastCalledWith('2026-11-10');

    rerender(<WeekStrip userId="u1" selectedDay="2026-11-12" today="2026-11-17" onSelect={onSelect} />);
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(onSelect).toHaveBeenLastCalledWith('2026-11-19');
  });

  it('selects an earlier day', async () => {
    const onSelect = vi.fn();
    render(<WeekStrip userId="u1" selectedDay="2026-11-17" today="2026-11-17" onSelect={onSelect} />);
    await userEvent.click(screen.getByRole('button', { name: /Monday, November 16/ }));
    expect(onSelect).toHaveBeenCalledWith('2026-11-16');
  });
});

describe('MonthSummaryCard', () => {
  it('counts goals on pace and shows the month so far', () => {
    render(
      <MemoryRouter>
        <MonthSummaryCard data={dashboard()} />
      </MemoryRouter>,
    );
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    expect(screen.getByText('Day 17 of 30')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Month elapsed' })).toHaveAttribute('aria-valuenow', '57');
  });

  it('counts active goals only, not waiting or not-approved ones', () => {
    const data = dashboard({
      goals: [
        goal({ id: 'a', on_track: true, current_value: 182, percentage: 61 }),
        goal({ id: 'b', status: 'pending', percentage: 0, on_track: true }),
        goal({ id: 'c', status: 'rejected', percentage: 0, on_track: true }),
      ],
    });
    render(
      <MemoryRouter>
        <MonthSummaryCard data={data} />
      </MemoryRouter>,
    );
    expect(screen.getByText('1 of 1')).toBeInTheDocument();
  });

  it('shows the streak and links the challenge to the family screen', () => {
    render(
      <MemoryRouter>
        <MonthSummaryCard data={dashboard()} />
      </MemoryRouter>,
    );
    expect(screen.getByText('12-day streak')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Challenge: 6 days left/ })).toHaveAttribute('href', '/group');
  });

  it('leaves the chips out when there is no streak or challenge', () => {
    render(
      <MemoryRouter>
        <MonthSummaryCard data={dashboard({ streak: 0, active_challenge: null })} />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/streak/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('MonthSummaryTiles', () => {
  it('averages active goals only', () => {
    const data = dashboard({
      goals: [goal({ id: 'a', percentage: 80 }), goal({ id: 'b', status: 'pending', percentage: 0 }), goal({ id: 'c', status: 'rejected', percentage: 0 })],
    });
    render(
      <MemoryRouter>
        <MonthSummaryTiles data={data} />
      </MemoryRouter>,
    );
    expect(screen.getByText('80%')).toBeInTheDocument();
  });

  it('shows on pace, streak, month average and the challenge', () => {
    render(
      <MemoryRouter>
        <MonthSummaryTiles data={dashboard()} />
      </MemoryRouter>,
    );
    expect(screen.getByText('12 days')).toBeInTheDocument();
    expect(screen.getByText('65%')).toBeInTheDocument(); // (61 + 33 + 100) / 3
    expect(screen.getByText('Bookshop challenge')).toBeInTheDocument();
  });
});

describe('ChallengeCard', () => {
  const challenge = dashboard().active_challenge!;

  it('shows the prize, days left and the leader', () => {
    render(<ChallengeCard challenge={challenge} currentUserId="u1" />);
    expect(screen.getByText('$25 Bookshop gift card')).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
    expect(screen.getByText(/Layla is leading/)).toBeInTheDocument();
  });

  it('says who picked the leader and what they weighed', () => {
    render(<ChallengeCard challenge={{ ...challenge, leader_set_by_name: 'Omar' }} currentUserId="u1" />);
    expect(
      screen.getByText(/Layla is leading, picked by Omar for consistency, goal difficulty and progress\./),
    ).toBeInTheDocument();
  });

  it('tells the leader it is them', () => {
    render(<ChallengeCard challenge={challenge} currentUserId="u2" />);
    expect(screen.getByText(/You are leading/)).toBeInTheDocument();
  });

  it('says when the winner is being picked', () => {
    render(<ChallengeCard challenge={{ ...challenge, status: 'judging' }} currentUserId="u1" variant="desktop" />);
    expect(screen.getByText(/winner is being picked/)).toBeInTheDocument();
    expect(screen.getByText('Ended')).toBeInTheDocument();
  });
});

describe('Month summary during a season', () => {
  const season = { id: 's', name: 'Ramadan 2026', start_date: '2026-11-15', end_date: '2026-12-13' };

  it('adds a pill on phones', () => {
    render(
      <MemoryRouter>
        <MonthSummaryCard data={dashboard({ selected_day: '2026-11-17' })} season={season} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Ramadan, day 3')).toBeInTheDocument();
  });

  it('adds a tile on desktop', () => {
    render(
      <MemoryRouter>
        <MonthSummaryTiles data={dashboard({ selected_day: '2026-11-17' })} season={season} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Ramadan')).toBeInTheDocument();
    expect(screen.getByText('Day 3 of 29')).toBeInTheDocument();
  });
});
