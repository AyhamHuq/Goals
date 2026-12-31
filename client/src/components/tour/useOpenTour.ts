import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePractice } from '../../practice/PracticeContext';
import { useToast } from '../Toast';

export const TOUR_FAILED = 'The tour could not be loaded. Check your connection and try again.';

/** Goes to the tour page of the real account, once its code is here; without it, says so and stays. */
export function useOpenTour(): () => Promise<void> {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { on: practising, leave } = usePractice();

  return useCallback(async () => {
    try {
      await import('./TourPage');
    } catch {
      showToast({ message: TOUR_FAILED, severity: 'error', duration: 6000 });
      return;
    }
    if (practising) await leave('/tour');
    else navigate('/tour');
  }, [practising, leave, navigate, showToast]);
}
