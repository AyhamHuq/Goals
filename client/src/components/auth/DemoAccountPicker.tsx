import React from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { DemoAccount } from '../../api/auth';
import { COLORS, FONTS } from '../../theme/tokens';
import { InitialAvatar } from '../shared/ui';

/** The "Try as..." pills: one tap signs in as a demo profile, through real sign-in. */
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
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.25, pt: 1 }}>
      <Typography
        component="span"
        sx={{ fontSize: 12, fontWeight: 600, color: COLORS.muted, textTransform: 'uppercase', letterSpacing: '0.06em' }}
      >
        Or try the demo as…
      </Typography>
      <Box sx={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 1 }}>
        {accounts.map((account) => (
          <ButtonBase
            key={account.email}
            aria-label={`Try as ${account.display_name}`}
            disabled={disabled}
            onClick={() => onPick(account)}
            sx={{
              height: 44,
              pl: 0.75,
              pr: 1.75,
              gap: 1,
              borderRadius: '22px',
              border: `1px solid ${COLORS.control}`,
              bgcolor: COLORS.surface,
              color: COLORS.ink,
              fontFamily: FONTS.body,
              fontSize: 14,
              fontWeight: 600,
              '&:hover': { borderColor: COLORS.ink },
              '&.Mui-disabled': { opacity: 0.6 },
            }}
          >
            <InitialAvatar name={account.display_name} color={account.avatar_color} size={32} />
            {account.display_name}
          </ButtonBase>
        ))}
      </Box>
    </Box>
  );
}
