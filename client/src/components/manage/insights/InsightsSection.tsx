import React, { useState } from 'react';
import { format } from 'date-fns';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import { useToast } from '../../Toast';
import { useInsights, useNudgeMember } from '../../../hooks/useManage';
import type { Bucket, Insights, InsightsMember, InsightsRange } from '../../../api/manage';
import { CARD_SX, COLORS, FONTS, SECTION_LABEL_SX } from '../../../theme/tokens';
import { InitialAvatar, SegmentedControl } from '../../shared/ui';
import { useIsDesktop } from '../../shell/shell';
import { errorMessage } from '../errorMessage';
import { BUCKET_LABELS, BUCKET_PHRASES, changeText, formatHour, plural, trendColor } from '../format';
import MemberGoalsSheet from './MemberGoalsSheet';

const BUCKETS: Bucket[] = ['morning', 'midday', 'evening', 'late'];
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
// Darkest = most logging, lightest = least
const SHADES = ['#E9E7E1', '#B9B5AD', '#8E8A83', '#5E5A53', '#3B3833'];

function Kpi({ label, value, trend, good }: { label: string; value: string; trend: string | null; good: boolean | null }) {
  return (
    <Box sx={{ ...CARD_SX, borderRadius: '16px', p: 1.75, display: 'flex', flexDirection: 'column', gap: '2px' }}>
      <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, color: COLORS.muted }}>{label}</Typography>
      <Typography component="span" sx={{ fontFamily: FONTS.display, fontSize: 24, fontWeight: 600 }}>{value}</Typography>
      {trend && (
        <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, color: trendColor(good) }}>{trend}</Typography>
      )}
    </Box>
  );
}

function Kpis({ data, desktop }: { data: Insights; desktop: boolean }) {
  const { kpis, range } = data;
  const prevLabel = range.prev?.label ?? null;
  const a = kpis.active;
  const progress = kpis.avg_progress;
  const closed = kpis.closed_out;

  const closedTrend =
    closed.prev_pct === null || prevLabel === null
      ? null
      : closed.pct === closed.prev_pct
        ? `Same as ${prevLabel}`
        : `${closed.pct > closed.prev_pct ? '+' : '−'}${Math.abs(closed.pct - closed.prev_pct)} pts vs ${prevLabel}`;

  return (
    <Box
      component="section"
      aria-label="Key numbers"
      sx={{ display: 'grid', gridTemplateColumns: desktop ? 'repeat(auto-fit, minmax(180px, 1fr))' : 'repeat(2, minmax(0, 1fr))', gap: desktop ? 1.5 : 1 }}
    >
      <Kpi
        label="Active this week"
        value={`${a.count} of ${a.total}`}
        trend={a.most_inactive ? `${a.most_inactive.display_name} inactive ${plural(a.most_inactive.days, 'day')}` : a.total > 0 ? 'Everyone is logging' : null}
        good={a.most_inactive ? false : true}
      />
      <Kpi
        label="Average progress"
        value={`${progress.pct}%`}
        trend={
          progress.delta === null || progress.compare_label === null
            ? null
            : progress.delta === 0
              ? `Same as ${progress.compare_label} pace`
              : `${progress.delta > 0 ? '+' : '−'}${Math.abs(progress.delta)} vs ${progress.compare_label} pace`
        }
        good={progress.delta === null ? null : progress.delta >= 0}
      />
      <Kpi
        label="Entries"
        value={String(kpis.entries.count)}
        trend={changeText(kpis.entries.change_pct, prevLabel)}
        good={kpis.entries.change_pct === null ? null : kpis.entries.change_pct >= 0}
      />
      <Kpi
        label="Days closed out"
        value={`${closed.pct}%`}
        trend={closedTrend}
        good={closed.prev_pct === null ? null : closed.pct >= closed.prev_pct}
      />
      {desktop && (
        <Kpi
          label="Cheers given"
          value={String(kpis.cheers.count)}
          trend={changeText(kpis.cheers.change_pct, prevLabel)}
          good={kpis.cheers.change_pct === null ? null : kpis.cheers.change_pct >= 0}
        />
      )}
    </Box>
  );
}

function Chart({ data, desktop }: { data: Insights; desktop: boolean }) {
  const { points } = data.series;
  const maxEntries = Math.max(1, ...points.map((p) => p.entries));
  const maxClosed = Math.max(1, ...points.map((p) => p.closed_out));
  const height = desktop ? 160 : 80;
  const total = points.reduce((n, p) => n + p.entries, 0);
  const avg = points.length > 0 ? Math.round((total / points.length) * 10) / 10 : 0;
  const unit = data.series.granularity === 'day' ? 'day' : 'week';

  return (
    <Box component="figure" sx={{ ...CARD_SX, m: 0, borderRadius: desktop ? '20px' : '20px', p: desktop ? 2.25 : 2, display: 'flex', flexDirection: 'column', gap: 1.25, flex: desktop ? '3 1 420px' : undefined, minWidth: 0 }}>
      <Box component="figcaption" sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', fontSize: 14, fontWeight: 600 }}>
        <span>{desktop ? 'Entries and days closed out' : `Entries per ${unit}`}</span>
        <Box component="span" sx={{ display: 'flex', gap: 1.75, fontSize: 12, color: COLORS.muted, fontWeight: 500 }}>
          {desktop ? (
            <>
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}><Box component="span" sx={{ width: 10, height: 10, borderRadius: '2px', bgcolor: COLORS.ink }} />Entries</Box>
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}><Box component="span" sx={{ width: 10, height: 10, borderRadius: '2px', bgcolor: COLORS.pace.on }} />Closed out</Box>
            </>
          ) : (
            <span>avg {avg}</span>
          )}
        </Box>
      </Box>
      <Box
        role="img"
        aria-label={`${total} entries over ${plural(points.length, unit)}, an average of ${avg} per ${unit}`}
        sx={{ display: 'flex', alignItems: 'flex-end', gap: desktop ? '6px' : '4px', height }}
      >
        {points.map((p, i) => (
          <Box key={p.date} sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'flex-end', gap: '2px', height: '100%' }}>
            <Box title={`${p.date}: ${p.entries} entries`} sx={{ flex: 1, height: `${(p.entries / maxEntries) * 100}%`, minHeight: p.entries > 0 ? 3 : 0, borderRadius: '3px', bgcolor: i === points.length - 1 && !desktop ? COLORS.faint : COLORS.ink }} />
            {desktop && (
              <Box title={`${p.date}: ${p.closed_out} closed out`} sx={{ flex: 1, height: `${(p.closed_out / maxClosed) * 100}%`, minHeight: p.closed_out > 0 ? 3 : 0, borderRadius: '3px', bgcolor: COLORS.pace.on }} />
            )}
          </Box>
        ))}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: COLORS.muted }}>
        <span>{points[0] ? format(new Date(`${points[0].date}T00:00:00`), 'MMM d') : ''}</span>
        <span>Today</span>
      </Box>
    </Box>
  );
}

function WhenPeopleLog({ data, desktop }: { data: Insights; desktop: boolean }) {
  const { cells, busiest } = data.when;
  const max = Math.max(0, ...cells.flat());
  const shade = (n: number) => (max === 0 || n === 0 ? SHADES[0] : SHADES[Math.min(4, Math.max(1, Math.ceil((n / max) * 4)))]);
  const byDay = WEEKDAYS.map((_, d) => cells.reduce((sum, row) => sum + (row[d] ?? 0), 0));
  const dayMax = Math.max(0, ...byDay);
  const dayShade = (n: number) => (dayMax === 0 || n === 0 ? SHADES[0] : SHADES[Math.min(4, Math.max(1, Math.ceil((n / dayMax) * 4)))]);

  const when = busiest.length > 0 ? busiest.map((b) => BUCKET_LABELS[b]).join(' and ') : null;
  const sentence = when
    ? `Busiest ${when} (${busiest.map((b) => BUCKET_PHRASES[b]).join(', ')}). Reminders go out at ${formatHour(data.reminder_hour)}.`
    : 'Nothing logged in this period yet.';

  return (
    <Box component="section" aria-label="When people log" sx={{ ...CARD_SX, p: desktop ? 2.25 : 2, display: 'flex', flexDirection: 'column', gap: 1.25, flex: desktop ? '2 1 300px' : undefined, minWidth: 0 }}>
      <Typography component="span" sx={{ fontSize: 14, fontWeight: 600 }}>When people log</Typography>
      {desktop ? (
        <Box role="img" aria-label={sentence} sx={{ display: 'grid', gridTemplateColumns: '84px repeat(7, minmax(0, 1fr))', gap: '4px', fontSize: 11, color: COLORS.muted, fontWeight: 600, alignItems: 'center' }}>
          <span />
          {WEEKDAYS.map((d, i) => <Box key={i} component="span" sx={{ textAlign: 'center' }}>{d}</Box>)}
          {BUCKETS.map((b, row) => (
            <React.Fragment key={b}>
              <span>{BUCKET_LABELS[b]}</span>
              {WEEKDAYS.map((_, col) => (
                <Box key={col} title={`${cells[row]?.[col] ?? 0} entries`} sx={{ height: 28, borderRadius: '6px', bgcolor: shade(cells[row]?.[col] ?? 0) }} />
              ))}
            </React.Fragment>
          ))}
        </Box>
      ) : (
        <Box role="img" aria-label={sentence} sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '4px' }}>
          {WEEKDAYS.map((d, i) => (
            <Box key={i} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
              <Box sx={{ width: '100%', height: 32, borderRadius: '8px', bgcolor: dayShade(byDay[i]) }} />
              <Box component="span" sx={{ fontSize: 11, color: COLORS.muted, fontWeight: 600 }}>{d}</Box>
            </Box>
          ))}
        </Box>
      )}
      <Typography sx={{ fontSize: 13, color: COLORS.muted, lineHeight: 1.45 }}>{sentence}</Typography>
    </Box>
  );
}

function MemberAction({ member, onView }: { member: InsightsMember; onView: (m: InsightsMember) => void }) {
  const nudge = useNudgeMember();
  const { showToast } = useToast();

  if (!member.inactive) {
    return (
      <Button size="small" variant="outlined" onClick={() => onView(member)} aria-label={`View ${member.display_name}'s goals`}>
        View
      </Button>
    );
  }
  const sent = member.nudged_today || nudge.isSuccess;
  return (
    <Button
      size="small"
      variant="outlined"
      disabled={sent || nudge.isPending}
      aria-label={`Send a nudge to ${member.display_name}`}
      onClick={async () => {
        try {
          await nudge.mutateAsync(member.id);
          showToast({ message: `Nudged ${member.display_name}` });
        } catch (err) {
          const code = errorMessage(err, '');
          showToast({
            severity: 'error',
            message:
              code === 'already_nudged'
                ? `${member.display_name} was already nudged today`
                : code === 'no_devices'
                  ? `${member.display_name} hasn't turned notifications on`
                  : code === 'not_now'
                    ? `${member.display_name} isn't taking nudges right now`
                    : 'Could not send the nudge',
          });
        }
      }}
    >
      {sent ? 'Nudged' : 'Send a nudge'}
    </Button>
  );
}

function daysLine(m: InsightsMember): string {
  if (m.inactive) return `No logs in ${plural(m.days_since_log, 'day')}`;
  return `Logged ${m.days_logged} of ${m.days_possible} days`;
}

function MembersBlock({ data, desktop, onView }: { data: Insights; desktop: boolean; onView: (m: InsightsMember) => void }) {
  const members = data.members;

  if (!desktop) {
    return (
      <Box component="section" aria-label="Members" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>Members</Typography>
        <Box component="ul" sx={{ ...CARD_SX, listStyle: 'none', m: 0, p: 0, '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
          {members.map((m) => (
            <Box key={m.id} component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, py: 1.25, pl: 1.75, pr: 1.5 }}>
              <InitialAvatar name={m.display_name} color={m.avatar_color} size={34} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap sx={{ fontSize: 14, fontWeight: 600 }}>{m.display_name}</Typography>
                <Typography sx={{ fontSize: 12, color: m.inactive ? COLORS.pace.close : COLORS.muted }}>{daysLine(m)}</Typography>
              </Box>
              {m.inactive ? <MemberAction member={m} onView={onView} /> : (
                <Typography component="span" sx={{ fontFamily: FONTS.display, fontSize: 16, fontWeight: 600 }}>
                  {m.avg_progress === null ? '–' : `${Math.round(m.avg_progress)}%`}
                </Typography>
              )}
            </Box>
          ))}
        </Box>
      </Box>
    );
  }

  const cell = { py: 1.25, px: 0, fontSize: 14, textAlign: 'left' as const };
  return (
    <Box component="section" aria-label="Members" sx={{ ...CARD_SX, borderRadius: '20px', px: 2.5, py: 1, overflowX: 'auto' }}>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
        <Box component="caption" sx={{ ...SECTION_LABEL_SX, textAlign: 'left', my: 1.5 }}>Members</Box>
        <thead>
          <Box component="tr" sx={{ color: COLORS.muted, '& th': { ...cell, fontSize: 12, fontWeight: 600 } }}>
            <th>Name</th>
            <th>Days logged</th>
            <th>Entries</th>
            <th>Avg progress</th>
            <th>Reminders</th>
            <th><Box component="span" sx={{ position: 'absolute', left: -9999 }}>Actions</Box></th>
          </Box>
        </thead>
        <tbody>
          {members.map((m) => (
            <Box component="tr" key={m.id} sx={{ borderTop: `1px solid ${COLORS.divider}`, '& td': cell }}>
              <td>
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.25, fontWeight: 600 }}>
                  <InitialAvatar name={m.display_name} color={m.avatar_color} size={30} />
                  {m.display_name}
                </Box>
              </td>
              <Box component="td" sx={{ color: m.inactive ? COLORS.pace.close : COLORS.ink }}>
                {m.days_logged} of {m.days_possible}
                {m.inactive ? ` · none in ${plural(m.days_since_log, 'day')}` : ''}
              </Box>
              <td>{m.entries}</td>
              <td>
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                  <Box component="span" sx={{ width: 64, height: 6, borderRadius: '3px', bgcolor: COLORS.track, overflow: 'hidden', display: 'inline-block' }}>
                    <Box component="span" sx={{ display: 'block', height: '100%', width: `${m.avg_progress ?? 0}%`, bgcolor: COLORS.ink }} />
                  </Box>
                  {m.avg_progress === null ? '–' : `${Math.round(m.avg_progress)}%`}
                </Box>
              </td>
              <td>{m.reminders_on ? 'On' : 'Off'}</td>
              <Box component="td" sx={{ textAlign: 'right !important' }}>
                <MemberAction member={m} onView={onView} />
              </Box>
            </Box>
          ))}
        </tbody>
      </Box>
    </Box>
  );
}

/** Manage group → Insights: how the group is doing, when people log, and who needs a nudge. */
export default function InsightsSection() {
  const desktop = useIsDesktop();
  const [range, setRange] = useState<InsightsRange>('month');
  const [viewing, setViewing] = useState<InsightsMember | null>(null);
  const insights = useInsights(range);

  const options: Array<{ value: InsightsRange; label: string }> = [
    { value: 'week', label: 'This week' },
    { value: 'month', label: format(new Date(), 'MMMM') },
    { value: 'quarter', label: '3 months' },
    ...(desktop ? [{ value: 'all' as const, label: 'All time' }] : []),
  ];

  const body = (() => {
    if (insights.isLoading) return <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>;
    if (insights.isError || !insights.data) return <Alert severity="error">Could not load insights. Please try again.</Alert>;
    const data = insights.data;
    return (
      <>
        <Kpis data={data} desktop={desktop} />
        {desktop ? (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'stretch' }}>
            <Chart data={data} desktop />
            <WhenPeopleLog data={data} desktop />
          </Box>
        ) : (
          <>
            <Chart data={data} desktop={false} />
            <WhenPeopleLog data={data} desktop={false} />
          </>
        )}
        <MembersBlock data={data} desktop={desktop} onView={setViewing} />
      </>
    );
  })();

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: desktop ? 2.5 : 2 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
        {desktop && <Typography component="h2" sx={{ fontSize: 18, fontWeight: 600 }}>How the group is doing</Typography>}
        <SegmentedControl ariaLabel="Time range" fullWidth={!desktop} size={desktop ? 'small' : 'medium'} value={range} onChange={setRange} options={options} sx={desktop ? undefined : { width: '100%' }} />
      </Box>
      {body}
      <MemberGoalsSheet userId={viewing?.id ?? null} name={viewing?.display_name ?? ''} onClose={() => setViewing(null)} />
    </Box>
  );
}
