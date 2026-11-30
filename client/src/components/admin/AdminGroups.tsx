import React from 'react';
import {
  Box, Typography, Card, CardActionArea, CardContent, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Paper, CircularProgress, useMediaQuery, useTheme,
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { formatDistanceToNow, format } from 'date-fns';
import { useAdminGroups } from '../../hooks/useAdmin';
import { writeStoredGroup } from '../../hooks/useAdminGroup';
import type { AdminGroup } from '../../api/admin';

function lastActive(g: AdminGroup): string {
  return g.last_active_at ? formatDistanceToNow(new Date(g.last_active_at), { addSuffix: true }) : 'Never';
}

/** Every group at a glance. Choosing one makes it the selected group and opens its Overview. */
export default function AdminGroups() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const navigate = useNavigate();
  const { data: groups, isLoading } = useAdminGroups();

  const open = (g: AdminGroup) => {
    writeStoredGroup(g.id);
    navigate(`/overview?group=${g.id}`);
  };

  return (
    <Box>
      <Typography variant="h5" fontWeight={700} gutterBottom>Groups</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Select a group to see its analytics across the dashboard.
      </Typography>

      {isLoading || !groups ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>
      ) : groups.length === 0 ? (
        <Typography color="text.secondary">No groups yet.</Typography>
      ) : isMobile ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {groups.map(g => (
            <Card key={g.id} elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 3 }}>
              <CardActionArea onClick={() => open(g)}>
                <CardContent>
                  <Typography fontWeight={700} gutterBottom>{g.name}</Typography>
                  <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block">Members</Typography>
                      <Typography variant="body2" fontWeight={600}>{g.member_count}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block">Claimed</Typography>
                      <Typography variant="body2" fontWeight={600}>{g.claimed_count}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block">Pending</Typography>
                      <Typography variant="body2" fontWeight={600}>{g.pending_requests}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block">Last active</Typography>
                      <Typography variant="body2">{lastActive(g)}</Typography>
                    </Box>
                  </Box>
                </CardContent>
              </CardActionArea>
            </Card>
          ))}
        </Box>
      ) : (
        <TableContainer component={Paper} elevation={0} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'divider' }}>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ '& th': { bgcolor: 'background.default', fontWeight: 600 } }}>
                <TableCell>Group</TableCell>
                <TableCell>Members</TableCell>
                <TableCell>Claimed</TableCell>
                <TableCell>Pending requests</TableCell>
                <TableCell>Last active</TableCell>
                <TableCell>Created</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {groups.map(g => (
                <TableRow key={g.id} hover onClick={() => open(g)} sx={{ cursor: 'pointer' }}>
                  <TableCell><Typography variant="body2" fontWeight={600}>{g.name}</Typography></TableCell>
                  <TableCell>{g.member_count}</TableCell>
                  <TableCell>{g.claimed_count}</TableCell>
                  <TableCell>{g.pending_requests}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    <Typography variant="caption" color="text.secondary">{lastActive(g)}</Typography>
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    <Typography variant="caption" color="text.secondary">
                      {format(new Date(g.created_at), 'MMM d, yyyy')}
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
