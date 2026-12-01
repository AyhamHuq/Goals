import React from 'react';
import { NavLink } from 'react-router-dom';
import { Box } from '@mui/material';
import { COLORS } from '../../theme/tokens';
import { SECTIONS, sectionCount, sectionPath, type ManageCounts } from './sections';

/** Desktop: the underline tab row under the group name, with an amber chip on what is waiting. */
export default function ManageTabs({ counts }: { counts: ManageCounts }) {
  return (
    <Box
      component="nav"
      aria-label="Manage group sections"
      sx={{ display: 'flex', gap: '4px', flexWrap: 'wrap', borderBottom: `1px solid ${COLORS.border}` }}
    >
      {SECTIONS.map((s) => {
        const count = sectionCount(s.key, counts);
        return (
          <Box
            key={s.key}
            component={NavLink}
            to={sectionPath(s.key)}
            sx={{
              height: 44,
              px: 1.75,
              mb: '-1px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.75,
              textDecoration: 'none',
              fontSize: 14,
              fontWeight: 600,
              color: COLORS.muted,
              borderBottom: '2px solid transparent',
              '&:hover': { color: COLORS.ink },
              '&.active': { color: COLORS.ink, borderBottomColor: COLORS.ink },
            }}
          >
            {s.label}
            {count > 0 && (
              <Box
                component="span"
                aria-label={`${count} waiting`}
                sx={{ height: 20, minWidth: 20, px: '6px', boxSizing: 'border-box', borderRadius: '10px', bgcolor: COLORS.challenge.bg, color: COLORS.challenge.icon, fontSize: 11, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              >
                {count}
              </Box>
            )}
          </Box>
        );
      })}
    </Box>
  );
}
