import React from 'react';
import { useSearchParams } from 'react-router-dom';
import PersonalDashboard from '../dashboard/PersonalDashboard';
import BigGoalPage from './BigGoalPage';

/** "/dashboard": Today, or with ?big=<id> that big goal's page. */
export default function TodayRoute() {
  const [searchParams] = useSearchParams();
  const big = searchParams.get('big');
  return big ? <BigGoalPage key={big} id={big} /> : <PersonalDashboard />;
}
