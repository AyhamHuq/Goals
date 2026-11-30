import React, { useEffect, useState } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  Box, AppBar, Toolbar, Typography, Drawer, SwipeableDrawer, List, ListItemButton,
  ListItemIcon, ListItemText, IconButton, Divider, useTheme, useMediaQuery, Tooltip,
  FormControl, InputLabel, Select, MenuItem, Chip,
} from '@mui/material';
import {
  Dashboard, People, BarChart, FileDownload, Menu as MenuIcon,
  AdminPanelSettings, Logout, Notifications, CardGiftcard, Groups,
} from '@mui/icons-material';
import { adminLogout } from '../../api/admin';
import { useAdminGroups } from '../../hooks/useAdmin';
import { useAdminGroup, readStoredGroup, writeStoredGroup } from '../../hooks/useAdminGroup';

const DRAWER_WIDTH = 220;
const ALL_GROUPS = 'all';

const NAV_ITEMS = [
  { path: '/overview', label: 'Overview', icon: Dashboard },
  { path: '/groups', label: 'Groups', icon: Groups },
  { path: '/users', label: 'Users', icon: People },
  { path: '/engagement', label: 'Engagement', icon: BarChart },
  { path: '/notifications', label: 'Notifications', icon: Notifications },
  { path: '/challenges', label: 'Challenges', icon: CardGiftcard },
  { path: '/export', label: 'Export', icon: FileDownload },
];

export default function AdminLayout() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { data: groups } = useAdminGroups();
  const { groupId, hasGroupParam, setGroupId, withGroup } = useAdminGroup();

  // The URL is the source of truth for the selected group. When it has none, fall back to the
  // last choice remembered in localStorage; a group that no longer exists is dropped.
  useEffect(() => {
    if (!groups) return;
    const exists = (id: string) => groups.some(g => g.id === id);
    if (groupId && !exists(groupId)) {
      setGroupId(undefined);
      return;
    }
    if (!hasGroupParam) {
      const stored = readStoredGroup();
      if (!stored) return;
      if (exists(stored)) setGroupId(stored);
      else writeStoredGroup(undefined);
    }
  }, [groups, groupId, hasGroupParam, location.pathname, setGroupId]);

  const selectedGroup = groups?.find(g => g.id === groupId);

  const handleGroupChange = (value: string) => {
    const id = value === ALL_GROUPS ? undefined : value;
    // A user/goal detail page may belong to another group, so go back to the list instead.
    if (/^\/(users|goals)\/[^/]+/.test(location.pathname)) {
      writeStoredGroup(id);
      navigate(withGroup('/users', id));
    } else {
      setGroupId(id);
    }
    if (isMobile) setDrawerOpen(false);
  };

  const handleLogout = async () => {
    await adminLogout();
    window.location.reload();
  };

  const drawerContent = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ p: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Box
          sx={{
            width: 36, height: 36, borderRadius: 2,
            background: 'linear-gradient(135deg, #6C5CE7, #a29bfe)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <AdminPanelSettings sx={{ color: 'white', fontSize: 20 }} />
        </Box>
        <Box>
          <Typography variant="subtitle2" fontWeight={700} lineHeight={1.2}>Admin</Typography>
          <Typography variant="caption" color="text.secondary">Goals Dashboard</Typography>
        </Box>
      </Box>
      <Divider />
      <Box sx={{ p: 1.5 }}>
        <FormControl size="small" fullWidth>
          <InputLabel id="admin-group-label">Group</InputLabel>
          <Select
            labelId="admin-group-label"
            label="Group"
            value={groupId ?? ALL_GROUPS}
            onChange={e => handleGroupChange(e.target.value)}
          >
            <MenuItem value={ALL_GROUPS}>All groups</MenuItem>
            {groupId && !groups && <MenuItem value={groupId} sx={{ display: 'none' }}>Loading...</MenuItem>}
            {(groups ?? []).map(g => (
              <MenuItem key={g.id} value={g.id}>{g.name}</MenuItem>
            ))}
          </Select>
        </FormControl>
      </Box>
      <Divider />
      <List sx={{ flex: 1, px: 1, pt: 1 }}>
        {NAV_ITEMS.map(item => {
          const active = location.pathname === item.path || location.pathname.startsWith(item.path + '/');
          return (
            <ListItemButton
              key={item.path}
              onClick={() => { navigate(withGroup(item.path)); if (isMobile) setDrawerOpen(false); }}
              selected={active}
              sx={{
                borderRadius: 2, mb: 0.5,
                '&.Mui-selected': {
                  bgcolor: 'primary.main',
                  color: 'white',
                  '& .MuiListItemIcon-root': { color: 'white' },
                  '&:hover': { bgcolor: 'primary.dark' },
                },
              }}
            >
              <ListItemIcon sx={{ minWidth: 36 }}>
                <item.icon fontSize="small" />
              </ListItemIcon>
              <ListItemText primary={item.label} primaryTypographyProps={{ fontSize: 14, fontWeight: active ? 600 : 400 }} />
            </ListItemButton>
          );
        })}
      </List>
      <Divider />
      <Box sx={{ p: 1 }}>
        <ListItemButton onClick={handleLogout} sx={{ borderRadius: 2 }}>
          <ListItemIcon sx={{ minWidth: 36 }}><Logout fontSize="small" /></ListItemIcon>
          <ListItemText primary="Log out" primaryTypographyProps={{ fontSize: 14 }} />
        </ListItemButton>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      {/* Desktop drawer */}
      {!isMobile && (
        <Drawer
          variant="permanent"
          sx={{
            width: DRAWER_WIDTH,
            flexShrink: 0,
            '& .MuiDrawer-paper': {
              width: DRAWER_WIDTH,
              boxSizing: 'border-box',
              borderRight: '1px solid',
              borderColor: 'divider',
            },
          }}
        >
          {drawerContent}
        </Drawer>
      )}

      {/* Mobile drawer — always mounted so Modal backdrop cleans up properly */}
      <SwipeableDrawer
        open={isMobile && drawerOpen}
        onOpen={() => setDrawerOpen(true)}
        onClose={() => setDrawerOpen(false)}
        disableSwipeToOpen
        sx={{ '& .MuiDrawer-paper': { width: DRAWER_WIDTH } }}
      >
        {drawerContent}
      </SwipeableDrawer>

      {/* Main content */}
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {isMobile && (
          <AppBar position="sticky" elevation={0} sx={{ borderBottom: '1px solid', borderColor: 'divider' }}>
            <Toolbar>
              <IconButton edge="start" onClick={() => setDrawerOpen(true)} sx={{ mr: 1 }}>
                <MenuIcon />
              </IconButton>
              <Typography variant="subtitle1" fontWeight={700} noWrap>Admin</Typography>
              <Box sx={{ flex: 1 }} />
              <Chip
                label={selectedGroup?.name ?? (groupId ? 'Group' : 'All groups')}
                size="small"
                onClick={() => setDrawerOpen(true)}
                sx={{ maxWidth: 160, mr: 1, color: 'inherit', bgcolor: 'action.hover' }}
              />
              <Tooltip title="Log out">
                <IconButton onClick={handleLogout} size="small"><Logout fontSize="small" /></IconButton>
              </Tooltip>
            </Toolbar>
          </AppBar>
        )}
        <Box sx={{ flex: 1, p: { xs: 2, sm: 3 }, overflowY: 'auto' }}>
          <Outlet />
        </Box>
      </Box>
    </Box>
  );
}
