import React from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Box, IconButton, Typography } from '@mui/material';
import { format } from 'date-fns';
import { useCurrentGroup } from '../../hooks/useGroups';
import { useInsights, useManageCounts, useManageMembers } from '../../hooks/useManage';
import { CARD_SX, COLORS, EYEBROW_SX, FONTS, SECTION_LABEL_SX } from '../../theme/tokens';
import { BackIcon, ChevronRightIcon, GiftIcon } from '../shell/icons';
import { HUB_ORDER, sectionCount, sectionDef, sectionPath } from './sections';
import { plural } from './format';

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 320},${44 - (v / max) * 40}`).join(' ');
  return (
    <svg width="100%" viewBox="0 0 320 48" role="img" aria-label="Entries per day this month" style={{ display: 'block' }}>
      <polyline points={points} fill="none" stroke={COLORS.ink} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Phone: the Manage group landing page: what needs you, the month at a glance, then every section. */
export default function ManageHub() {
  const navigate = useNavigate();
  const group = useCurrentGroup();
  const counts = useManageCounts(true);
  const insights = useInsights('month');
  const members = useManageMembers();
  const data = insights.data;
  const groupName = group.data?.name ?? '';

  const subtitle = (key: (typeof HUB_ORDER)[number]): string => {
    const def = sectionDef(key);
    const waiting = sectionCount(key, counts);
    if (key === 'people' && waiting > 0) return `${plural(waiting, 'join request')} waiting`;
    if (key === 'types' && waiting > 0) return `${waiting} waiting for review`;
    if (key === 'challenges' && waiting > 0) return 'Needs your attention';
    if (key === 'reminders' && members.data) {
      const on = members.data.members.filter((m) => m.reminders_on).length;
      return `${on} of ${members.data.members.length} have reminders on`;
    }
    return def.blurb;
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: 1 }}>
      <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <IconButton aria-label="Back to Today" onClick={() => navigate('/dashboard')} sx={{ width: 44, height: 44, ml: -1.25 }}>
          <BackIcon />
        </IconButton>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <Box component="span" sx={EYEBROW_SX}>Manage group</Box>
          <Typography component="h1" variant="h4" sx={{ fontSize: 26 }}>{groupName}</Typography>
        </Box>
      </Box>

      {counts.total > 0 && (
        <Box component="section" aria-label="Needs you" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>Needs you · {counts.total}</Typography>
          {counts.challenge > 0 && (
            <Box
              component={RouterLink}
              to={sectionPath('challenges')}
              sx={{ display: 'flex', alignItems: 'center', gap: 1.5, bgcolor: COLORS.challenge.bg, border: `1px solid ${COLORS.challenge.border}`, borderRadius: '16px', p: 1.75, textDecoration: 'none', color: COLORS.ink }}
            >
              <Box component="span" aria-hidden="true" sx={{ width: 36, height: 36, borderRadius: '12px', bgcolor: COLORS.surface, color: COLORS.challenge.icon, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <GiftIcon size={18} />
              </Box>
              <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>Challenge needs you</Typography>
                <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>Set the leader or pick the winner</Typography>
              </Box>
              <ChevronRightIcon size={18} />
            </Box>
          )}
          {(counts.members > 0 || counts.goalTypes > 0) && (
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
              {counts.members > 0 && (
                <Box component={RouterLink} to={sectionPath('people')} sx={{ ...CARD_SX, borderRadius: '16px', p: 1.75, textDecoration: 'none', color: COLORS.ink, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <Typography component="span" sx={{ fontFamily: FONTS.display, fontSize: 24, fontWeight: 600 }}>{counts.members}</Typography>
                  <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>{counts.members === 1 ? 'join request' : 'join requests'}</Typography>
                </Box>
              )}
              {counts.goalTypes > 0 && (
                <Box component={RouterLink} to={sectionPath('types')} sx={{ ...CARD_SX, borderRadius: '16px', p: 1.75, textDecoration: 'none', color: COLORS.ink, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <Typography component="span" sx={{ fontFamily: FONTS.display, fontSize: 24, fontWeight: 600 }}>{counts.goalTypes}</Typography>
                  <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>goal types to review</Typography>
                </Box>
              )}
            </Box>
          )}
        </Box>
      )}

      {data && (
        <Box
          component={RouterLink}
          to={sectionPath('insights')}
          aria-label={`${format(new Date(), 'MMMM')} at a glance. Open insights`}
          sx={{ ...CARD_SX, p: 2, display: 'flex', flexDirection: 'column', gap: 1.75, textDecoration: 'none', color: COLORS.ink }}
        >
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>{format(new Date(), 'MMMM')} at a glance</Typography>
            <Typography component="span" sx={{ fontSize: 13, fontWeight: 600 }}>Insights ›</Typography>
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1 }}>
            {[
              [`${data.kpis.active.count} of ${data.kpis.active.total}`, 'active this week'],
              [`${data.kpis.avg_progress.pct}%`, 'avg progress'],
              [String(data.kpis.entries.count), 'entries'],
            ].map(([value, label]) => (
              <Box key={label} sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <Typography component="span" sx={{ fontFamily: FONTS.display, fontSize: 22, fontWeight: 600 }}>{value}</Typography>
                <Typography component="span" sx={{ fontSize: 12, color: COLORS.muted }}>{label}</Typography>
              </Box>
            ))}
          </Box>
          <Sparkline values={data.series.points.map((p) => p.entries)} />
        </Box>
      )}

      <Box component="nav" aria-label="Admin sections" sx={{ ...CARD_SX, display: 'flex', flexDirection: 'column' }}>
        {HUB_ORDER.map((key, i) => {
          const def = sectionDef(key);
          const waiting = sectionCount(key, counts);
          return (
            <Box
              key={key}
              component={RouterLink}
              to={sectionPath(key)}
              sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.5, px: 1.75, minHeight: 44, textDecoration: 'none', color: COLORS.ink, borderBottom: i === HUB_ORDER.length - 1 ? 'none' : `1px solid ${COLORS.divider}` }}
            >
              <Box component="span" aria-hidden="true" sx={{ width: 34, height: 34, borderRadius: '10px', bgcolor: '#F0EEE8', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={def.icon} /></svg>
              </Box>
              <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '1px', minWidth: 0 }}>
                <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>{def.label}</Typography>
                <Typography component="span" sx={{ fontSize: 12, color: COLORS.muted }}>{subtitle(key)}</Typography>
              </Box>
              {waiting > 0 && (
                <Box component="span" aria-label={`${waiting} waiting`} sx={{ height: 22, minWidth: 22, px: '6px', boxSizing: 'border-box', borderRadius: '11px', bgcolor: COLORS.challenge.bg, color: COLORS.challenge.icon, fontSize: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  {waiting}
                </Box>
              )}
              <ChevronRightIcon size={16} />
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
