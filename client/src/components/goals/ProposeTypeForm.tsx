import React from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import type { GoalType } from '../../types';
import { COLORS, FONTS } from '../../theme/tokens';
import { Field, Hint, TextInput } from './fields';
import { IconPicker, KIND_LABELS, UnitsEditor } from './GoalTypeEditor';
import type { TypeDraft } from './typeDraft';

const KIND_DESCRIPTIONS: Record<GoalType, string> = {
  accumulation:
    'Each log adds up toward a target, like pages read or laps swum. Goals can be total, daily or weekly.',
  measurement:
    'Each log replaces the last one, like weight or waist size. Goals have a start value and a target.',
};

interface ProposeTypeFormProps {
  draft: TypeDraft;
  onChange: (draft: TypeDraft) => void;
  /** Admins' proposals are approved at once */
  isAdmin: boolean;
  error?: string | null;
  /** Show the page heading (the phone's full-screen step; the desktop dialog has its own) */
  showHeading?: boolean;
}

/** The "Propose a type" form: name, how it is tracked, icon, and units with their rates. */
export default function ProposeTypeForm({
  draft,
  onChange,
  isAdmin,
  error,
  showHeading = true,
}: ProposeTypeFormProps) {
  return (
    <Box
      component="form"
      noValidate
      onSubmit={(e: React.FormEvent) => e.preventDefault()}
      sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        {showHeading && (
          <Typography
            component="h1"
            sx={{
              fontFamily: FONTS.display,
              fontSize: 28,
              fontWeight: 600,
              letterSpacing: '-0.02em',
              lineHeight: 1.15,
            }}
          >
            Propose a type
          </Typography>
        )}
        <Typography sx={{ fontSize: 15, color: COLORS.muted }}>
          {isAdmin
            ? 'As an admin, your type is approved right away and everyone in the group can use it.'
            : 'Once an admin approves it, everyone in the group can use it.'}
        </Typography>
      </Box>

      <Field label="Type name">
        <TextInput
          data-tour="type-name"
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
          placeholder="e.g. Swimming"
        />
      </Field>

      <Box component="fieldset" sx={{ border: 'none', m: 0, p: 0, minWidth: 0 }}>
        <Box component="legend" sx={{ fontSize: 13, fontWeight: 600, p: 0, mb: 1 }}>
          How is it tracked?
        </Box>
        <Box
          role="radiogroup"
          aria-label="How is it tracked"
          sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}
        >
          {(['accumulation', 'measurement'] as const).map((kind) => {
            const checked = draft.goal_type === kind;
            return (
              <ButtonBase
                key={kind}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => onChange({ ...draft, goal_type: kind })}
                sx={{
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 1.5,
                  p: 1.75,
                  borderRadius: '16px',
                  border: checked ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.control}`,
                  bgcolor: COLORS.surface,
                  color: COLORS.ink,
                  fontFamily: FONTS.body,
                  '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
                }}
              >
                <Box
                  aria-hidden="true"
                  sx={{
                    width: 20,
                    height: 20,
                    borderRadius: '10px',
                    border: `2px solid ${COLORS.ink}`,
                    boxSizing: 'border-box',
                    flexShrink: 0,
                    mt: '1px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Box
                    sx={{
                      width: 10,
                      height: 10,
                      borderRadius: '5px',
                      bgcolor: checked ? COLORS.ink : 'transparent',
                    }}
                  />
                </Box>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                    {KIND_LABELS[kind]}
                  </Box>
                  <Box component="span" sx={{ fontSize: 13, color: COLORS.muted, lineHeight: 1.4 }}>
                    {KIND_DESCRIPTIONS[kind]}
                  </Box>
                </Box>
              </ButtonBase>
            );
          })}
        </Box>
      </Box>

      <Box component="fieldset" sx={{ border: 'none', m: 0, p: 0, minWidth: 0 }}>
        <Box component="legend" sx={{ fontSize: 13, fontWeight: 600, p: 0, mb: 1 }}>
          Icon
        </Box>
        <IconPicker value={draft.icon} onChange={(icon) => onChange({ ...draft, icon })} />
      </Box>

      <UnitsEditor draft={draft} onChange={onChange} addLabel="+ Add another unit" />
      <Hint>
        Rates can be approximate, like 1 lecture ≈ 3 hours. Things that don&apos;t relate, like laps
        and minutes, work better as separate types.
      </Hint>

      {error && (
        <Typography role="alert" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.danger }}>
          {error}
        </Typography>
      )}
    </Box>
  );
}
