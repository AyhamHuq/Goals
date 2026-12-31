import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Box, CircularProgress, IconButton, Typography } from '@mui/material';
import { useUserContext } from '../../context/UserContext';
import { useCurrentGroup } from '../../hooks/useGroups';
import { CARD_SX, COLORS, EYEBROW_SX, SECTION_LABEL_SX } from '../../theme/tokens';
import { InitialAvatar } from '../shared/ui';
import { BackIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';

/** /members for someone who is not an admin: who is in the group, nothing to manage. */
export default function MembersReadOnly() {
  const { selectedUser } = useUserContext();
  const group = useCurrentGroup();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();

  if (group.isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress />
      </Box>
    );
  }
  if (group.isError || !group.data) {
    return <Alert severity="error">Could not load your group. Please try again.</Alert>;
  }

  const { name, members } = group.data;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: isDesktop ? 0 : 1 }}>
      <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        {!isDesktop && (
          <IconButton aria-label="Back to Today" onClick={() => navigate('/dashboard')} sx={{ width: 44, height: 44, ml: -1.25 }}>
            <BackIcon />
          </IconButton>
        )}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <Box component="span" sx={isDesktop ? { fontSize: 14, fontWeight: 600, color: COLORS.muted } : EYEBROW_SX}>
            Your group · {members.length} {members.length === 1 ? 'member' : 'members'}
          </Box>
          <Typography component="h1" variant="h4" sx={{ fontSize: isDesktop ? 34 : 26 }}>
            {name}
          </Typography>
        </Box>
      </Box>
      <Box component="section" aria-label="Members" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
          Members · {members.length}
        </Typography>
        <Box component="ul" data-tour="members-list" sx={{ ...CARD_SX, listStyle: 'none', m: 0, p: 0, maxWidth: isDesktop ? 560 : undefined, '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
          {members.map((m) => (
            <Box key={m.id} component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.25, px: 2 }}>
              <InitialAvatar name={m.display_name} color={m.avatar_color} size={36} />
              <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 600 }}>
                {m.display_name}
                {m.id === selectedUser?.id && (
                  <Box component="span" sx={{ color: COLORS.muted, fontWeight: 500 }}>
                    {' '}
                    (you)
                  </Box>
                )}
              </Typography>
              {m.role === 'admin' && (
                <Box component="span" sx={{ height: 22, px: 1.25, borderRadius: '11px', bgcolor: COLORS.segBg, fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center' }}>
                  Admin
                </Box>
              )}
              {!m.claimed && <Typography component="span" sx={{ fontSize: 12, color: COLORS.pace.close }}>Hasn&apos;t signed in yet</Typography>}
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}
