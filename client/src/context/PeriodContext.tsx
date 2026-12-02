import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';

interface PeriodContextValue {
  selectedDay: string;         // 'YYYY-MM-DD'
  setSelectedDay: (day: string) => void;
  periodKey: string;           // derived: selectedDay.slice(0, 7)
  isCurrentPeriod: boolean;    // periodKey === current month
  isToday: boolean;            // selectedDay === today
  goToToday: () => void;
  goToPreviousDay: () => void;
  goToNextDay: () => void;     // no-op if isToday
}

const PeriodContext = createContext<PeriodContextValue | undefined>(undefined);

/** How often to look for a new day while the app stays open, on top of checking when it regains focus. */
const DAY_CHECK_MS = 60_000;

const todayKey = () => format(new Date(), 'yyyy-MM-dd');

export function PeriodProvider({ children }: { children: React.ReactNode }) {
  const [todayStr, setTodayStr] = useState(todayKey);
  const [selectedDay, setSelectedDay] = useState<string>(todayStr);
  const todayRef = useRef(todayStr);
  const currentMonth = todayStr.slice(0, 7);

  // A phone app can stay open for days, so "today" is not fixed at load. When the date rolls over,
  // a person looking at today moves to the new today (pace and goals are per day); one looking at
  // a day they picked stays there.
  useEffect(() => {
    const check = () => {
      const now = todayKey();
      const previous = todayRef.current;
      if (now === previous) return;
      todayRef.current = now;
      setTodayStr(now);
      setSelectedDay((selected) => (selected === previous ? now : selected));
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, DAY_CHECK_MS);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(timer);
    };
  }, []);

  const periodKey = selectedDay.slice(0, 7);
  const isCurrentPeriod = periodKey === currentMonth;
  const isToday = selectedDay === todayStr;

  function goToToday() {
    setSelectedDay(todayKey());
  }

  function goToPreviousDay() {
    const d = new Date(selectedDay + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    setSelectedDay(d.toISOString().split('T')[0]);
  }

  function goToNextDay() {
    if (isToday) return;
    const d = new Date(selectedDay + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    const next = d.toISOString().split('T')[0];
    // Never allow navigating past today
    if (next <= todayStr) {
      setSelectedDay(next);
    }
  }

  return (
    <PeriodContext.Provider
      value={{ selectedDay, setSelectedDay, periodKey, isCurrentPeriod, isToday, goToToday, goToPreviousDay, goToNextDay }}
    >
      {children}
    </PeriodContext.Provider>
  );
}

export function usePeriodContext(): PeriodContextValue {
  const ctx = useContext(PeriodContext);
  if (!ctx) throw new Error('usePeriodContext must be used within PeriodProvider');
  return ctx;
}
