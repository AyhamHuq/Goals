import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { GoalWithProgress } from '../../types';
import { isActive } from '../../utils/goalStatus';
import ProgressLogDialog from '../progress/ProgressLogDialog';

/**
 * A notification's "Log 12 pages" link opens Today as `/dashboard?log=<goalId>&amount=<n>`. Once
 * the goals are in, this opens the log sheet for that goal prefilled with n and strips the two
 * params, so a refresh or the back button does not open the sheet again.
 */
export default function DeepLinkLog({ goals, loaded }: { goals: GoalWithProgress[]; loaded: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [target, setTarget] = useState<{ goalId: string; amount?: number } | null>(null);
  const goalId = searchParams.get('log');
  const amountParam = searchParams.get('amount');

  useEffect(() => {
    if (!goalId || !loaded) return;
    const goal = goals.find((g) => g.id === goalId);
    if (goal && isActive(goal)) {
      const amount = Number(amountParam);
      setTarget({ goalId, amount: Number.isFinite(amount) && amount > 0 ? amount : undefined });
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('log');
        next.delete('amount');
        return next;
      },
      { replace: true },
    );
  }, [goalId, amountParam, loaded, goals, setSearchParams]);

  const goal = target ? goals.find((g) => g.id === target.goalId) : undefined;
  if (!target || !goal) return null;
  return <ProgressLogDialog open onClose={() => setTarget(null)} goal={goal} initialAmount={target.amount} />;
}
