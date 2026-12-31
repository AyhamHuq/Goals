import React from 'react';
import { Box, ButtonBase, InputBase, Typography } from '@mui/material';
import { COLORS, FONTS, RADII, SECTION_LABEL_SX } from '../../../theme/tokens';
import BottomSheet from '../../shared/BottomSheet';

export interface PickerItem {
  id: string;
  name: string;
  /** The line under the name */
  sub: string;
  disabled?: boolean;
}

export interface PickerGroup {
  key: string;
  title: string;
  items: PickerItem[];
}

interface PickerSearch {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name and placeholder, e.g. "Search goal types" */
  label: string;
}

interface PickerSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  groups: PickerGroup[];
  selectedId?: string;
  onPick: (id: string) => void;
  footer?: string;
  /** Shows a search box; the caller filters `groups` */
  search?: PickerSearch;
  /** Shown when there are no groups */
  emptyText?: string;
}

export const ChevronDownIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <path d="M4 6l4 4 4-4" fill="none" stroke={COLORS.muted} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const SearchIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <circle cx="7" cy="7" r="4.5" fill="none" stroke={COLORS.muted} strokeWidth="1.6" />
    <path d="M10.5 10.5L14 14" stroke={COLORS.muted} strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

const CheckIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
    <path d="M4 9.5l3.2 3.2L14 6" fill="none" stroke={COLORS.ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * A grouped list in a bottom sheet (a dialog on desktop): a title and Done, an optional search
 * box, headed groups of two-line rows with one marked, and a note at the foot. Rows marked
 * `disabled` are shown but cannot be picked.
 */
export default function PickerSheet({ open, onClose, title, groups, selectedId, onPick, footer, search, emptyText }: PickerSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} maxWidth="xs" ariaLabel={title}>
      <Box sx={{ display: 'flex', flexDirection: 'column', pt: 1, pb: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2.5, pb: 1.25 }}>
          <Typography component="h2" sx={{ fontFamily: FONTS.display, fontSize: 20, fontWeight: 600, color: COLORS.ink }}>
            {title}
          </Typography>
          <ButtonBase
            onClick={onClose}
            sx={{ height: 44, px: 0.5, fontFamily: FONTS.body, fontSize: 14, fontWeight: 600, color: COLORS.link, borderRadius: '8px' }}
          >
            Done
          </ButtonBase>
        </Box>

        {search && (
          <Box sx={{ px: 2.5, pb: 1.25 }}>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                height: 44,
                px: 1.5,
                borderRadius: RADII.input,
                border: `1px solid ${COLORS.border}`,
                bgcolor: COLORS.inputBg,
              }}
            >
              <SearchIcon />
              <InputBase
                type="search"
                value={search.value}
                onChange={(e) => search.onChange(e.target.value)}
                placeholder={search.label}
                inputProps={{ 'aria-label': search.label }}
                sx={{ flex: 1, fontSize: 15, color: COLORS.ink }}
              />
            </Box>
          </Box>
        )}

        <Box sx={{ overflowY: 'auto', maxHeight: 'min(60vh, 480px)', px: 1.5 }}>
          {groups.map((group) => (
            <Box key={group.key} role="group" aria-label={group.title}>
              <Typography component="h3" sx={{ ...SECTION_LABEL_SX, px: 1, pt: 1.25, pb: 0.5, fontSize: 12 }}>
                {group.title}
              </Typography>
              {group.items.map((item) => {
                const on = item.id === selectedId;
                return (
                  <ButtonBase
                    key={item.id}
                    data-tour="picker-item"
                    data-tour-id={item.id}
                    disabled={item.disabled}
                    aria-pressed={on}
                    onClick={() => onPick(item.id)}
                    sx={{
                      width: '100%',
                      minHeight: 56,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 1.5,
                      px: 1,
                      py: 1,
                      borderRadius: '12px',
                      textAlign: 'left',
                      fontFamily: FONTS.body,
                      color: item.disabled ? COLORS.faint : COLORS.ink,
                      bgcolor: on ? COLORS.bg : 'transparent',
                    }}
                  >
                    <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                      <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                        {item.name}
                      </Box>
                      <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                        {item.sub}
                      </Box>
                    </Box>
                    {on && <CheckIcon />}
                  </ButtonBase>
                );
              })}
            </Box>
          ))}
          {groups.length === 0 && emptyText && (
            <Typography sx={{ px: 1, py: 2.5, fontSize: 14, color: COLORS.muted }}>{emptyText}</Typography>
          )}
          {footer && (
            <Typography sx={{ px: 1, pt: 1.5, fontSize: 12, lineHeight: 1.4, color: COLORS.muted }}>{footer}</Typography>
          )}
        </Box>
      </Box>
    </BottomSheet>
  );
}
