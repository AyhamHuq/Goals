import React, { useState, useMemo } from 'react';
import {
  Box, Typography, Paper, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TableSortLabel, Avatar, Chip, Skeleton, Tooltip,
  LinearProgress, Card, CardContent, useMediaQuery, useTheme,
} from '@mui/material';
import { NotificationsActive, NotificationsOff, LocalFireDepartment } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import TimeRangeFilter, { daysAgo, today } from './shared/TimeRangeFilter';
import { useAdminUsers } from '../../hooks/useAdmin';
import { useAdminGroup } from '../../hooks/useAdminGroup';
import type { TimeRange, AdminUser } from '../../types/admin';
import { formatDistanceToNow } from 'date-fns';
import ClaimLinkButton from './ClaimLinkButton';

type SortKey = keyof AdminUser;
type SortDir = 'asc' | 'desc';

function SortableCell({
  field, label, sortKey, sortDir, onSort,
}: {
  field: SortKey;
  label: string;
  sortKey: SortKey;
  sortDir: SortDir;
  onSort: (key: SortKey) => void;
}) {
  return (
    <TableCell sortDirection={sortKey === field ? sortDir : false} sx={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
      <TableSortLabel
        active={sortKey === field}
        direction={sortKey === field ? sortDir : 'asc'}
        onClick={() => onSort(field)}
      >
        {label}
      </TableSortLabel>
    </TableCell>
  );
}

function ClaimedChip({ claimed }: { claimed: boolean }) {
  return (
    <Chip
      size="small"
      label={claimed ? 'Claimed' : 'Not claimed'}
      sx={{
        height: 22,
        fontWeight: 700,
        bgcolor: claimed ? '#00C9A722' : 'action.hover',
        color: claimed ? '#00A589' : 'text.secondary',
      }}
    />
  );
}

function UserCard({ user, onClick, showGroup }: { user: AdminUser; onClick: () => void; showGroup?: boolean }) {
  const completionColor = user.avg_completion >= 80 ? '#00C9A7' : user.avg_completion >= 50 ? '#FFB830' : '#FF6B6B';
  return (
    <Card
      onClick={onClick}
      sx={{ cursor: 'pointer', '&:active': { transform: 'scale(0.98)' }, transition: 'transform 0.1s' }}
    >
      <CardContent sx={{ pb: '12px !important' }}>
        <Box display="flex" alignItems="center" gap={1.5} mb={1.5}>
          <Avatar sx={{ width: 40, height: 40, bgcolor: user.avatar_color, fontSize: 16 }}>
            {user.display_name[0]}
          </Avatar>
          <Box flex={1} minWidth={0}>
            <Typography variant="body1" fontWeight={700} noWrap>{user.display_name}</Typography>
            <Typography variant="caption" color="text.secondary">
              {user.last_active_at
                ? `Active ${formatDistanceToNow(new Date(user.last_active_at), { addSuffix: true })}`
                : 'Never active'}
            </Typography>
            {showGroup && user.group_name && (
              <Typography variant="caption" color="text.secondary" display="block" noWrap>
                {user.group_name}
              </Typography>
            )}
          </Box>
          {user.push_reminders_enabled
            ? <NotificationsActive sx={{ fontSize: 18, color: '#00C9A7' }} />
            : <NotificationsOff sx={{ fontSize: 18, color: 'text.disabled' }} />}
        </Box>
        <Box display="flex" gap={2} flexWrap="wrap">
          <Box>
            <Typography variant="caption" color="text.secondary" display="block">Goals</Typography>
            <Typography variant="body2" fontWeight={700}>{user.goals_count}</Typography>
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary" display="block">Entries</Typography>
            <Typography variant="body2" fontWeight={700}>{user.entries_count}</Typography>
          </Box>
          <Box flex={1} minWidth={60}>
            <Typography variant="caption" color="text.secondary" display="block">Avg %</Typography>
            <Box display="flex" alignItems="center" gap={1}>
              <LinearProgress
                variant="determinate"
                value={user.avg_completion}
                sx={{
                  flex: 1, height: 6, borderRadius: 3, bgcolor: 'action.hover',
                  '& .MuiLinearProgress-bar': { bgcolor: completionColor },
                }}
              />
              <Typography variant="body2" fontWeight={700} sx={{ minWidth: 32 }}>{user.avg_completion}%</Typography>
            </Box>
          </Box>
          {user.streak > 0 && (
            <Box>
              <Typography variant="caption" color="text.secondary" display="block">Streak</Typography>
              <Chip
                icon={<LocalFireDepartment sx={{ fontSize: '14px !important' }} />}
                label={user.streak}
                size="small"
                sx={{ bgcolor: '#FF6B6B22', color: '#FF6B6B', fontWeight: 700, height: 22 }}
              />
            </Box>
          )}
        </Box>
        <Box display="flex" alignItems="center" justifyContent="space-between" gap={1} mt={1.5}>
          <ClaimedChip claimed={user.claimed} />
          <ClaimLinkButton userId={user.id} displayName={user.display_name} claimed={user.claimed} />
        </Box>
      </CardContent>
    </Card>
  );
}

export default function AdminUsers() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [range, setRange] = useState<TimeRange>('30d');
  const [from, setFrom] = useState(() => daysAgo(30));
  const [to, setTo] = useState(today);
  const [sortKey, setSortKey] = useState<SortKey>('entries_count');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const navigate = useNavigate();
  const { groupId, withGroup } = useAdminGroup();
  const showGroup = !groupId; // with a group selected, every row is in it
  const { data: users, isLoading } = useAdminUsers(from, to, groupId);

  const sorted = useMemo(() => {
    if (!users) return [];
    return [...users].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const cmp = typeof av === 'string' && typeof bv === 'string'
        ? av.localeCompare(bv)
        : Number(av ?? 0) - Number(bv ?? 0);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [users, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('desc'); }
  };

  return (
    <Box>
      <Typography variant="h5" fontWeight={700} gutterBottom>Users</Typography>

      <Box sx={{ mb: 3 }}>
        <TimeRangeFilter from={from} to={to} range={range} onRangeChange={(r, f, t) => { setRange(r); setFrom(f); setTo(t); }} />
      </Box>

      {/* Mobile: card layout */}
      {isMobile ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {isLoading
            ? Array.from({ length: 4 }).map((_, i) => (
              <Card key={i}><CardContent><Skeleton height={80} /></CardContent></Card>
            ))
            : sorted.map(user => (
              <UserCard key={user.id} user={user} showGroup={showGroup} onClick={() => navigate(withGroup(`/users/${user.id}`))} />
            ))}
        </Box>
      ) : (
        /* Desktop: full table */
        <TableContainer component={Paper} elevation={0} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'divider' }}>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ '& th': { bgcolor: 'background.default' } }}>
                <SortableCell field="display_name" label="User" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                {showGroup && (
                  <SortableCell field="group_name" label="Group" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                )}
                <SortableCell field="goals_count" label="Goals" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                <SortableCell field="entries_count" label="Entries" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                <SortableCell field="avg_completion" label="Avg %" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                <SortableCell field="streak" label="Streak" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                <SortableCell field="likes_given" label="Likes Given" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                <SortableCell field="likes_received" label="Likes Recv" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                <SortableCell field="period_count" label="Months" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                <TableCell sx={{ fontWeight: 600 }}>Push</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>Login</TableCell>
                <SortableCell field="last_active_at" label="Last Active" sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
              </TableRow>
            </TableHead>
            <TableBody>
              {isLoading
                ? Array.from({ length: 4 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: showGroup ? 12 : 11 }).map((__, j) => (
                      <TableCell key={j}><Skeleton /></TableCell>
                    ))}
                  </TableRow>
                ))
                : sorted.map(user => (
                  <TableRow
                    key={user.id}
                    hover
                    onClick={() => navigate(withGroup(`/users/${user.id}`))}
                    sx={{ cursor: 'pointer' }}
                  >
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Avatar sx={{ width: 28, height: 28, bgcolor: user.avatar_color, fontSize: 12 }}>
                          {user.display_name[0]}
                        </Avatar>
                        <Typography variant="body2" fontWeight={500}>{user.display_name}</Typography>
                      </Box>
                    </TableCell>
                    {showGroup && <TableCell sx={{ whiteSpace: 'nowrap' }}>{user.group_name ?? '—'}</TableCell>}
                    <TableCell>{user.goals_count}</TableCell>
                    <TableCell>{user.entries_count}</TableCell>
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <LinearProgress
                          variant="determinate"
                          value={user.avg_completion}
                          sx={{ width: 50, height: 6, borderRadius: 3, bgcolor: 'action.hover',
                            '& .MuiLinearProgress-bar': { bgcolor: user.avg_completion >= 80 ? '#00C9A7' : user.avg_completion >= 50 ? '#FFB830' : '#FF6B6B' } }}
                        />
                        <Typography variant="body2">{user.avg_completion}%</Typography>
                      </Box>
                    </TableCell>
                    <TableCell>
                      {user.streak > 0 && (
                        <Chip
                          icon={<LocalFireDepartment sx={{ fontSize: '14px !important' }} />}
                          label={user.streak}
                          size="small"
                          sx={{ bgcolor: '#FF6B6B22', color: '#FF6B6B', fontWeight: 700, height: 22 }}
                        />
                      )}
                    </TableCell>
                    <TableCell>{user.likes_given}</TableCell>
                    <TableCell>{user.likes_received}</TableCell>
                    <TableCell>{user.period_count}</TableCell>
                    <TableCell>
                      <Tooltip title={user.push_reminders_enabled ? 'Reminders on' : 'Reminders off'}>
                        {user.push_reminders_enabled
                          ? <NotificationsActive sx={{ fontSize: 18, color: '#00C9A7' }} />
                          : <NotificationsOff sx={{ fontSize: 18, color: 'text.disabled' }} />}
                      </Tooltip>
                    </TableCell>
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <ClaimedChip claimed={user.claimed} />
                        <ClaimLinkButton userId={user.id} displayName={user.display_name} claimed={user.claimed} />
                      </Box>
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      <Typography variant="caption" color="text.secondary">
                        {user.last_active_at
                          ? formatDistanceToNow(new Date(user.last_active_at), { addSuffix: true })
                          : '—'}
                      </Typography>
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>
  );
}
