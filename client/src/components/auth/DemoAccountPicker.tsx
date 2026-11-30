import React from 'react';
import { Avatar, Box, ButtonBase, Typography } from '@mui/material';
import { DemoAccount } from '../../api/auth';

/**
 * The "Try as..." row: one tap signs in as a demo profile. It is the old avatar picker's look
 * (round gradient avatars on the purple backdrop), but each tap goes through real sign-in.
 */
export default function DemoAccountPicker({
  accounts,
  disabled,
  onPick,
}: {
  accounts: DemoAccount[];
  disabled?: boolean;
  onPick: (account: DemoAccount) => void;
}) {
  return (
    <Box sx={{ width: '100%', mt: 3 }}>
      <Typography
        variant="body2"
        align="center"
        sx={{
          color: 'rgba(255,255,255,0.7)',
          mb: 1,
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: '0.1em',
          fontSize: '0.7rem',
        }}
      >
        Try as…
      </Typography>
      <Box sx={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: { xs: 0.5, sm: 1 } }}>
        {accounts.map((account, index) => (
          <ButtonBase
            key={account.email}
            aria-label={`Try as ${account.display_name}`}
            disabled={disabled}
            onClick={() => onPick(account)}
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 1,
              p: 1.25,
              borderRadius: 3,
              transition: 'transform 0.2s cubic-bezier(0.2,0.8,0.2,1)',
              animation: `fadeSlideUp 400ms ease-out ${index * 50}ms both`,
              '@keyframes fadeSlideUp': {
                from: { opacity: 0, transform: 'translateY(20px)' },
                to: { opacity: 1, transform: 'translateY(0)' },
              },
              '&:active': { transform: 'scale(0.9)' },
              '&.Mui-disabled': { opacity: 0.6 },
            }}
          >
            <Avatar
              sx={{
                width: 60,
                height: 60,
                fontSize: 24,
                fontWeight: 800,
                border: '3px solid rgba(255,255,255,0.35)',
                boxShadow: `0 4px 16px ${account.avatar_color}66`,
                background: `radial-gradient(circle at 35% 35%, rgba(255,255,255,0.15), transparent), ${account.avatar_color}`,
              }}
            >
              {account.display_name[0].toUpperCase()}
            </Avatar>
            <Typography
              variant="caption"
              sx={{ fontWeight: 500, color: 'rgba(255,255,255,0.85)', fontSize: '0.82rem' }}
            >
              {account.display_name}
            </Typography>
          </ButtonBase>
        ))}
      </Box>
    </Box>
  );
}
