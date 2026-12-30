import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import type { GoalWithProgress } from '../../../types';

vi.mock('../../progress/ProgressLogDialog', () => ({
  default: ({ open, goal, initialAmount }: { open: boolean; goal: { id: string; title: string }; initialAmount?: number }) =>
    open ? <div role="dialog" aria-label={`Log ${goal.title}`}>{`amount:${initialAmount ?? 'none'}`}</div> : null,
}));

import DeepLinkLog from '../DeepLinkLog';

const goal = (id: string, status?: string) =>
  ({ id, title: `Goal ${id}`, status, start_date: '2026-11-01', end_date: '2026-11-30' }) as unknown as GoalWithProgress;

function Where() {
  const location = useLocation();
  return <div data-testid="where">{location.pathname + location.search}</div>;
}

function renderAt(url: string, goals: GoalWithProgress[], loaded = true) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <DeepLinkLog day="2026-11-17" goals={goals} loaded={loaded} />
      <Where />
    </MemoryRouter>,
  );
}

describe('DeepLinkLog', () => {
  it('opens the log sheet for the goal with the amount, then strips the params', async () => {
    renderAt('/dashboard?log=g2&amount=12', [goal('g1'), goal('g2')]);
    expect(await screen.findByRole('dialog', { name: 'Log Goal g2' })).toHaveTextContent('amount:12');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/dashboard$/));
  });

  it('keeps other params, such as the open goal', async () => {
    renderAt('/dashboard?goal=g1&log=g2&amount=3', [goal('g1'), goal('g2')]);
    await screen.findByRole('dialog');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/dashboard?goal=g1'));
  });

  it('opens without an amount when it is missing or not a positive number', async () => {
    renderAt('/dashboard?log=g1&amount=abc', [goal('g1')]);
    expect(await screen.findByRole('dialog')).toHaveTextContent('amount:none');
  });

  it('waits for the goals to load', async () => {
    const { rerender } = renderAt('/dashboard?log=g1&amount=5', [], false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('log=g1');
    rerender(
      <MemoryRouter initialEntries={['/dashboard?log=g1&amount=5']}>
        <DeepLinkLog day="2026-11-17" goals={[goal('g1')]} loaded />
        <Where />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('dialog')).toHaveTextContent('amount:5');
  });

  it('ignores a goal that is not there or is not active, and still cleans the url', async () => {
    renderAt('/dashboard?log=nope&amount=5', [goal('g1')]);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/dashboard$/));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not open a goal that is waiting for approval', async () => {
    renderAt('/dashboard?log=g1', [goal('g1', 'pending')]);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/dashboard$/));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does nothing without a log param', () => {
    renderAt('/dashboard', [goal('g1')]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('DeepLinkLog for a goal that is not running', () => {
  it('only strips the params', async () => {
    renderAt('/dashboard?log=g1&amount=5', [{ ...goal('g1'), end_date: '2026-11-10' }]);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/dashboard$/));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
