import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { PeriodProvider, usePeriodContext } from '../PeriodContext';

function Probe() {
  const { selectedDay, isToday, isCurrentPeriod, setSelectedDay } = usePeriodContext();
  return (
    <div>
      <span data-testid="day">{selectedDay}</span>
      <span data-testid="today">{String(isToday)}</span>
      <span data-testid="current">{String(isCurrentPeriod)}</span>
      <button onClick={() => setSelectedDay('2026-12-01')}>pick Dec 1</button>
    </div>
  );
}

const day = () => screen.getByTestId('day').textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(2026, 11, 2, 23, 50)); // Dec 2, 23:50 local
});

afterEach(() => {
  vi.useRealTimers();
});

/** A phone app left open overnight: time passes, then the app is brought back to the front. */
function nextMorning() {
  act(() => {
    vi.setSystemTime(new Date(2026, 11, 3, 8, 0));
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

describe('PeriodProvider across midnight', () => {
  it('moves to the new day when it was showing today', () => {
    render(<PeriodProvider><Probe /></PeriodProvider>);
    expect(day()).toBe('2026-12-02');

    nextMorning();

    expect(day()).toBe('2026-12-03');
    expect(screen.getByTestId('today').textContent).toBe('true');
  });

  it('leaves a day the person picked themselves alone', () => {
    render(<PeriodProvider><Probe /></PeriodProvider>);
    act(() => screen.getByText('pick Dec 1').click());

    nextMorning();

    expect(day()).toBe('2026-12-01');
    expect(screen.getByTestId('today').textContent).toBe('false');
  });

  it('notices the new day on a timer even without a focus event', () => {
    render(<PeriodProvider><Probe /></PeriodProvider>);

    act(() => {
      vi.setSystemTime(new Date(2026, 11, 3, 0, 5));
      vi.advanceTimersByTime(60_000);
    });

    expect(day()).toBe('2026-12-03');
  });

  it('follows the month too', () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 50));
    render(<PeriodProvider><Probe /></PeriodProvider>);
    expect(screen.getByTestId('current').textContent).toBe('true');

    act(() => {
      vi.setSystemTime(new Date(2027, 0, 1, 8, 0));
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(day()).toBe('2027-01-01');
    expect(screen.getByTestId('current').textContent).toBe('true');
  });
});

function Stepper() {
  const { selectedDay, isFuture, goToNextDay, goToToday } = usePeriodContext();
  return (
    <div>
      <span data-testid="day">{selectedDay}</span>
      <span data-testid="future">{String(isFuture)}</span>
      <button onClick={goToNextDay}>next</button>
      <button onClick={goToToday}>today</button>
    </div>
  );
}

describe('PeriodProvider looking ahead', () => {
  it('steps past today, says so, and comes back', () => {
    render(<PeriodProvider><Stepper /></PeriodProvider>);
    expect(screen.getByTestId('future').textContent).toBe('false');

    act(() => screen.getByText('next').click());
    expect(day()).toBe('2026-12-03');
    expect(screen.getByTestId('future').textContent).toBe('true');

    act(() => screen.getByText('today').click());
    expect(day()).toBe('2026-12-02');
    expect(screen.getByTestId('future').textContent).toBe('false');
  });

  it('is not ahead any more once the day picked arrives', () => {
    render(<PeriodProvider><Stepper /></PeriodProvider>);
    act(() => screen.getByText('next').click());

    nextMorning();

    expect(day()).toBe('2026-12-03');
    expect(screen.getByTestId('future').textContent).toBe('false');
  });
});
