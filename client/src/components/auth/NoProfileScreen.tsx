import React from 'react';
import { Box, Button, Paper, Typography } from '@mui/material';
import AuthShell from './AuthShell';
import { useSignOut } from '../../hooks/useSignOut';
import { useUserContext } from '../../context/UserContext';

/**
 * Shown to someone who is signed in but whose login is not attached to a profile in any group.
 * (Group onboarding will replace this; for now a claim link or the group admin sorts it out.)
 */
export default function NoProfileScreen() {
  const signOut = useSignOut();
  const { authUser } = useUserContext();

  return (
    <AuthShell title="Almost there">
      <Paper
        elevation={0}
        sx={{
          width: '100%',
          borderRadius: 4,
          p: 3,
          display: 'grid',
          gap: 2,
          boxShadow: '0 12px 40px rgba(0,0,0,0.25)',
        }}
      >
        <Typography variant="body1">
          Your account isn&apos;t linked to a group yet. Open the claim link you were sent, or ask
          your group admin.
        </Typography>
        {authUser && (
          <Typography variant="caption" color="text.secondary">
            Signed in as {authUser.email}
          </Typography>
        )}
        <Box>
          <Button
            variant="contained"
            size="large"
            fullWidth
            onClick={() => void signOut()}
            sx={{
              py: 1.5,
              fontWeight: 800,
              borderRadius: 3,
              bgcolor: '#6C5CE7',
              '&:hover': { bgcolor: '#5A4BD1' },
            }}
          >
            Sign out
          </Button>
        </Box>
      </Paper>
    </AuthShell>
  );
}
