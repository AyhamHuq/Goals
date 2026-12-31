import React, { useEffect, useMemo, useState } from 'react';
import { Box, ButtonBase, Skeleton, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { useGroupCompare } from '../../../hooks/useDashboard';
import { useSeasons } from '../../../hooks/useSeasons';
import { useSoFarPeriod } from '../../../hooks/useSoFarPeriod';
import { useUserContext } from '../../../context/UserContext';
import type { CategoryUnit, GroupCompareResponse, SeasonSummary, UserGoalSummary } from '../../../types';
import { CARD_SX, COLORS, FONTS, RADII } from '../../../theme/tokens';
import {
  defaultType,
  fmt,
  footnote,
  headline,
  paceLast7,
  rateText,
  runningTotals,
  toUnit,
  typeGroups,
  typeSub,
} from '../../../utils/race';
import { formatLongDate, formatShortDate } from '../../../utils/dates';
import { localToday } from '../../../utils/goalMonth';
import { runningSeason, seasonDay, seasonShortName } from '../../../utils/seasons';
import { Figure, PaceBar } from '../../shared/ui';
import { useIsDesktop } from '../../shell/shell';
import PickerSheet, { ChevronDownIcon, PickerGroup } from './PickerSheet';
import RaceChart, { RaceLine } from './RaceChart';

const NOT_RATED = "Can't convert until the admin sets a rate";
const UNIT_FOOTER = "Rates come from the group's goal types. An admin can add or fix one in Manage group.";
const TYPE_FOOTER = 'Most-tracked types come first. A type needs two people this month to compare.';
const OTHER_BAR = COLORS.faint;

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const mainOf = (units: CategoryUnit[]) => units.find((u) => u.is_main) ?? units[0];

/** One of the two picker buttons: a small label over the current choice, and a chevron. */
function PickerButton({ label, value, onClick, tour, sx }: { label: string; value: string; onClick: () => void; tour?: string; sx?: object }) {
  return (
    <ButtonBase
      data-tour={tour}
      data-tour-id={value}
      onClick={onClick}
      aria-haspopup="dialog"
      sx={{
        height: 48,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        px: '14px',
        borderRadius: RADII.input,
        border: `1px solid ${COLORS.border}`,
        bgcolor: COLORS.surface,
        color: COLORS.ink,
        textAlign: 'left',
        fontFamily: FONTS.body,
        ...sx,
      }}
    >
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Box component="span" sx={{ fontSize: 11, fontWeight: 600, color: COLORS.muted }}>
          {label}
        </Box>
        <Box component="span" sx={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {value}
        </Box>
      </Box>
      <ChevronDownIcon />
    </ButtonBase>
  );
}

interface Standing {
  id: string;
  name: string;
  isMe: boolean;
  /** Daily progress in the displayed unit, from day 1 to the viewed day */
  daily: number[];
}

function standingsOf(data: GroupCompareResponse, unit: CategoryUnit, currentUserId: string): Standing[] {
  return data.members.map((m) => {
    const isMe = m.user.id === currentUserId;
    return {
      id: m.user.id,
      name: isMe ? 'You' : m.user.display_name,
      isMe,
      daily: m.daily.slice(0, data.days).map((v) => toUnit(v, unit)),
    };
  });
}

function Race({
  data,
  measurement,
  unit,
  currentUserId,
  isToday,
  isDesktop,
  span,
}: {
  /** Over a season, the days it covers: "since Feb 8", or "from Feb 8 to Mar 8" once ended */
  span: string | null;
  data: GroupCompareResponse;
  measurement: boolean;
  unit: CategoryUnit;
  currentUserId: string;
  isToday: boolean;
  isDesktop: boolean;
}) {
  const mainUnit = mainOf(data.category.units).name;
  const standings = standingsOf(data, unit, currentUserId);
  const note = footnote(
    unit,
    mainUnit,
    data.unconverted.map((u) => ({ name: u.user.id === currentUserId ? 'You' : u.user.display_name, unit: u.unit })),
    span ? `Counts every ${data.category.name} log ${span}, whichever goal it was for.` : undefined,
  );
  const subject = measurement
    ? `${cap(unit.name)} ${span ? `change ${span}` : 'from starting reading'}`
    : `${cap(unit.name)} ${span ?? 'this month'}, running total`;
  const paceLabel = `${cap(unit.name)}${measurement ? ' change' : ''} a day, last 7 days`;

  if (standings.length === 0) {
    return (
      <Box sx={{ ...CARD_SX, p: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography sx={{ fontSize: 14, color: COLORS.muted }}>Nobody has logged in {data.category.name} yet.</Typography>
        <Typography sx={{ fontSize: 12, lineHeight: 1.4, color: COLORS.muted }}>{note}</Typography>
      </Box>
    );
  }

  const lines: RaceLine[] = standings
    .map((s) => {
      const values = runningTotals(s.daily);
      return { id: s.id, name: s.name, isMe: s.isMe, values: measurement && values.length > 0 ? [0, ...values] : values };
    })
    .sort((a, b) => (b.values[b.values.length - 1] ?? 0) - (a.values[a.values.length - 1] ?? 0));
  const totals = lines.map((l) => ({ name: l.name, isMe: l.isMe, total: l.values[l.values.length - 1] ?? 0 }));

  const start = parseISO(data.start_date);
  const end = parseISO(data.end_date);
  const metric = measurement ? 'Change from starting readings for' : 'Running total of';
  const sameMonth = data.start_date.slice(0, 7) === data.end_date.slice(0, 7);
  const ariaLabel = `${metric} ${data.category.name} in ${unit.name}, ${format(start, 'MMMM d')} to ${format(end, sameMonth ? 'd' : 'MMMM d')}. ${totals
    .map((t) => `${t.name} ${fmt(t.total)}`)
    .join(', ')}.`;

  const pace = standings
    .map((s) => ({ id: s.id, name: s.name, isMe: s.isMe, perDay: paceLast7(s.daily) }))
    .sort((a, b) => b.perDay - a.perDay);
  const fastest = pace[0].perDay > 0 ? pace[0].perDay : 1;

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: isDesktop ? '2fr 1fr' : '1fr', gap: isDesktop ? 2 : 1.5, alignItems: 'start' }}>
      <Box sx={{ ...CARD_SX, p: 2, display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, color: COLORS.muted }}>
            {subject}
          </Typography>
          <Typography component="p" sx={{ m: 0, fontFamily: FONTS.display, fontSize: 18, fontWeight: 600, lineHeight: 1.25, color: COLORS.ink }}>
            {headline(totals, unit.name)}
          </Typography>
        </Box>
        <RaceChart
          lines={lines}
          startLabel={format(start, 'MMM d')}
          endLabel={isToday ? 'Today' : format(end, 'MMM d')}
          ariaLabel={ariaLabel}
          width={isDesktop ? 560 : 316}
          height={isDesktop ? 260 : 230}
        />
      </Box>

      <Box component="section" aria-label={paceLabel} sx={{ ...CARD_SX, overflow: 'hidden' }}>
        <Box sx={{ px: 2, pt: 1.5, pb: 0.75, fontSize: 12, fontWeight: 600, color: COLORS.muted }}>{paceLabel}</Box>
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {pace.map((p) => (
            <Box component="li" key={p.id} sx={{ display: 'flex', alignItems: 'center', gap: '10px', px: 2, py: 0.75 }}>
              <Box
                component="span"
                sx={{ width: 64, flexShrink: 0, fontSize: 13, fontWeight: 600, color: COLORS.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {p.name}
              </Box>
              <Box sx={{ flex: 1 }}>
                <PaceBar pct={(p.perDay / fastest) * 100} color={p.isMe ? COLORS.ink : OTHER_BAR} height={6} />
              </Box>
              <Figure size={14} sx={{ width: 40, textAlign: 'right', color: COLORS.ink }}>
                {fmt(p.perDay)}
              </Figure>
            </Box>
          ))}
        </Box>
        <Typography sx={{ px: 2, pt: 1, pb: 1.5, fontSize: 12, lineHeight: 1.4, color: COLORS.muted }}>
          {measurement && 'Positive values show change in your goal’s direction. '}
          {note}
        </Typography>
      </Box>
    </Box>
  );
}

/**
 * Family, by goal type: the month, or a season, as a race. Pick a goal type and the unit to show
 * it in, and see everyone's progress and recent pace.
 */
export default function GoalTypeRace({
  users,
  currentUserId,
  onSeason,
}: {
  users: UserGoalSummary[];
  currentUserId: string;
  /** What the page says above its title while the race is over a season; null for the month */
  onSeason?: (eyebrow: string | null) => void;
}) {
  const { selectedUser } = useUserContext();
  const { periodKey, selectedDay, isToday } = useSoFarPeriod();
  const isDesktop = useIsDesktop();

  const [typeId, setTypeId] = useState<string>();
  const [unitName, setUnitName] = useState<string>();
  const [sheet, setSheet] = useState<'type' | 'over' | 'unit' | null>(null);
  /** 'month' or a season's id; unset follows whatever is running on the viewed day */
  const [overId, setOverId] = useState<string>();
  const [query, setQuery] = useState('');

  const allGroups = useMemo(() => typeGroups(users, currentUserId, ''), [users, currentUserId]);
  const comparable = useMemo(() => allGroups.filter((g) => g.key !== 'solo').flatMap((g) => g.types), [allGroups]);
  // A type that is gone (a new month, nobody tracks it any more) falls back to the default
  const selected = comparable.find((t) => t.id === typeId) ?? defaultType(allGroups);

  const { data: seasons, isLoading: seasonsLoading } = useSeasons();
  // Latest first: the one just gone is the one most looked back on
  const started: SeasonSummary[] = (seasons ?? []).filter((s) => s.start_date <= selectedDay).reverse();
  const season =
    overId === 'month' ? null : (started.find((s) => s.id === overId) ?? runningSeason(started, selectedDay));
  const seasonName = season ? seasonShortName(season, started) : null;
  const today = localToday();

  const eyebrow = !season
    ? null
    : season.end_date < selectedDay
      ? `${seasonName} · ended ${formatLongDate(season.end_date)}`
      : `${seasonName} · day ${seasonDay(season, selectedDay).day} of ${seasonDay(season, selectedDay).length}`;
  useEffect(() => {
    onSeason?.(eyebrow);
    return () => onSeason?.(null);
  }, [eyebrow, onSeason]);

  // Waiting for the seasons avoids showing the month and then swapping it for one
  const over = seasonsLoading ? undefined : season ? { seasonId: season.id } : periodKey;
  const compare = useGroupCompare(selectedUser?.group_id, selected?.id, over, selectedDay);

  if (!selected) {
    return (
      <Typography sx={{ py: 4, textAlign: 'center', color: COLORS.muted }}>
        Nothing to compare yet. A goal type needs two people this month.
      </Typography>
    );
  }

  // The response has the rates; before it arrives, the dashboard's copy of the units names the buttons
  const units = compare.data?.category.id === selected.id ? compare.data.category.units : selected.units;
  const mainUnit = mainOf(units);
  const unit = units.find((u) => u.name === unitName && u.to_base !== null) ?? mainUnit;

  const closeSheet = () => {
    setSheet(null);
    setQuery('');
  };

  const typeSheetGroups: PickerGroup[] = typeGroups(users, currentUserId, query).map((g) => ({
    key: g.key,
    title: g.title,
    items: g.types.map((t) => ({ id: t.id, name: t.name, sub: typeSub(t), disabled: g.key === 'solo' })),
  }));

  const rated = units.filter((u) => u.to_base !== null);
  const unrated = units.filter((u) => u.to_base === null);
  const unitSheetGroups: PickerGroup[] = [
    {
      key: 'rated',
      title: 'Units with a rate',
      items: rated.map((u) => ({ id: u.name, name: u.name, sub: rateText(u, mainUnit.name) ?? '' })),
    },
  ];
  if (unrated.length > 0) {
    unitSheetGroups.push({
      key: 'unrated',
      title: 'No rate yet',
      items: unrated.map((u) => ({ id: u.name, name: u.name, sub: NOT_RATED, disabled: true })),
    });
  }

  const monthName = format(parseISO(`${periodKey}-01`), 'MMMM');
  const overSheetGroups: PickerGroup[] = [
    {
      key: 'month',
      title: 'Month',
      items: [{ id: 'month', name: monthName, sub: 'The calendar month' }],
    },
    {
      key: 'seasons',
      title: 'Seasons',
      items: started.map((s) => ({
        id: s.id,
        name: s.name,
        sub: `${formatShortDate(s.start_date)} to ${formatShortDate(s.end_date)}`,
      })),
    },
  ];
  const hasSeasons = started.length > 0;
  // Three buttons do not fit a phone's width, so there the unit takes its own row
  const unitButton = !hasSeasons || units.length > 1;

  let body: React.ReactNode;
  if (compare.isError) {
    body = <Typography sx={{ py: 4, textAlign: 'center', color: COLORS.pace.behind, fontWeight: 600 }}>Could not load the comparison.</Typography>;
  } else if (!compare.data) {
    body = (
      <Box sx={{ display: 'grid', gridTemplateColumns: isDesktop ? '2fr 1fr' : '1fr', gap: isDesktop ? 2 : 1.5 }}>
        <Skeleton variant="rounded" height={isDesktop ? 340 : 330} sx={{ borderRadius: '20px' }} />
        <Skeleton variant="rounded" height={isDesktop ? 340 : 190} sx={{ borderRadius: '20px' }} />
      </Box>
    );
  } else {
    body = (
      <Race
        data={compare.data}
        measurement={selected.goalType === 'measurement'}
        unit={unit}
        currentUserId={currentUserId}
        isToday={compare.data.season ? isToday && compare.data.end_date === selectedDay : isToday}
        isDesktop={isDesktop}
        span={
          season && compare.data.season
            ? season.end_date < today
              ? `from ${formatShortDate(season.start_date)} to ${formatShortDate(season.end_date)}`
              : `since ${formatShortDate(season.start_date)}`
            : null
        }
      />
    );
  }

  return (
    <Box data-tour="race" sx={{ display: 'flex', flexDirection: 'column', gap: isDesktop ? 2 : 1.5 }}>
      <Box sx={{ display: 'flex', flexWrap: hasSeasons && !isDesktop ? 'wrap' : 'nowrap', gap: 1 }}>
        <PickerButton
          label="Goal type"
          value={selected.name}
          onClick={() => setSheet('type')}
          sx={isDesktop ? { width: 280 } : { flex: hasSeasons ? '1 1 40%' : 1, minWidth: 0 }}
        />
        {hasSeasons && (
          <PickerButton
            label="Over"
            value={seasonName ?? monthName}
            onClick={() => setSheet('over')}
            tour="race-over"
            sx={isDesktop ? { width: 200 } : { flex: '1 1 40%', minWidth: 0 }}
          />
        )}
        {unitButton && (
          <PickerButton
            label="Show in"
            value={unit.name}
            onClick={() => setSheet('unit')}
            tour="race-unit"
            sx={hasSeasons && !isDesktop ? { flex: '1 1 100%' } : { width: 128, flexShrink: 0 }}
          />
        )}
      </Box>

      {body}

      <PickerSheet
        open={sheet === 'type'}
        onClose={closeSheet}
        title="Goal type"
        groups={typeSheetGroups}
        selectedId={selected.id}
        onPick={(id) => {
          setTypeId(id);
          setUnitName(undefined);
          closeSheet();
        }}
        footer={TYPE_FOOTER}
        search={{ value: query, onChange: setQuery, label: 'Search goal types' }}
        emptyText="No goal types match."
      />
      <PickerSheet
        open={sheet === 'over'}
        onClose={closeSheet}
        title="Over"
        groups={overSheetGroups}
        selectedId={season?.id ?? 'month'}
        onPick={(id) => {
          setOverId(id);
          closeSheet();
        }}
        footer="A season counts everything logged between its dates."
      />
      <PickerSheet
        open={sheet === 'unit'}
        onClose={closeSheet}
        title={`Show ${selected.name} in`}
        groups={unitSheetGroups}
        selectedId={unit.name}
        onPick={(id) => {
          setUnitName(id);
          closeSheet();
        }}
        footer={UNIT_FOOTER}
      />
    </Box>
  );
}
