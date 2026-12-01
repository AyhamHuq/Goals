import React, { useState } from 'react';
import axios from 'axios';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import { useUserContext } from '../../context/UserContext';
import { useCategories, useGoalTypeRequests, useUpdateGoalType } from '../../hooks/useCategories';
import type { Category } from '../../types';
import { CARD_SX, COLORS, FONTS, SECTION_LABEL_SX } from '../../theme/tokens';
import { useToast } from '../Toast';
import BottomSheet from '../shared/BottomSheet';
import { useIsDesktop } from '../shell/shell';
import { ChevronRightIcon, TypeBadge } from '../shell/icons';
import GoalTypeEditor, { KIND_LABELS } from '../goals/GoalTypeEditor';
import { TypeDraft, draftEdits, makeDraft, validateDraft } from '../goals/typeDraft';
import RequestReviewBody, { ProposerLine } from './RequestReviewBody';
import {
  RequestItem,
  mergeRequests,
  requestKindLabel,
  requestMeta,
  reviewPath,
  unitRequestRate,
  unitsSummary,
} from './requests';
import { useRequestReview } from './useRequestReview';

/** Don't approve / Approve (or Approve with changes) for the review in front of the admin. */
export function ReviewActions({
  approveLabel,
  busy,
  onReject,
  onApprove,
  fullWidth,
}: {
  approveLabel: string;
  busy: boolean;
  onReject: () => void;
  onApprove: () => void;
  fullWidth?: boolean;
}) {
  return (
    <Box
      sx={{
        display: fullWidth ? 'grid' : 'flex',
        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
        justifyContent: 'flex-end',
        gap: 1.25,
        flexWrap: 'wrap',
      }}
    >
      <Button
        variant="outlined"
        size="large"
        disabled={busy}
        onClick={onReject}
        sx={{ color: COLORS.danger }}
      >
        Don&apos;t approve
      </Button>
      <Button variant="contained" size="large" disabled={busy} onClick={onApprove}>
        {approveLabel}
      </Button>
    </Box>
  );
}

/** Desktop: the review panel for the request chosen in the waiting list. */
function ReviewPanel({ item }: { item: RequestItem }) {
  const review = useRequestReview(item);
  return (
    <Box
      component="section"
      aria-label={`Review ${item.req.name}`}
      sx={{
        ...CARD_SX,
        borderRadius: '22px',
        p: 2.75,
        display: 'flex',
        flexDirection: 'column',
        gap: 2.25,
      }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography component="h2" sx={{ m: 0, fontSize: 20, fontWeight: 600 }}>
          Review: {item.req.name}
        </Typography>
        <ProposerLine item={item} />
      </Box>
      <RequestReviewBody item={item} review={review} desktop />
      <ReviewActions
        busy={review.busy}
        approveLabel={review.edited ? 'Approve with changes' : 'Approve'}
        onReject={() => void review.reject()}
        onApprove={() => void review.approve()}
      />
    </Box>
  );
}

/** Edit an approved type: name, icon, rates and added units (no renaming or removing units). */
function EditTypeSheet({ type, onClose }: { type: Category; onClose: () => void }) {
  const { showToast } = useToast();
  const update = useUpdateGoalType();
  const [original] = useState<TypeDraft>(() => makeDraft(type));
  const [draft, setDraft] = useState<TypeDraft>(original);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    const problem = validateDraft(draft);
    if (problem) {
      setError(problem);
      return;
    }
    // The tracking kind cannot change on an approved type
    const { edits, changed } = draftEdits(original, draft);
    if (!changed) {
      onClose();
      return;
    }
    const { goal_type: _ignored, ...allowed } = edits;
    void _ignored;
    try {
      await update.mutateAsync({ id: type.id, edits: allowed });
      showToast({ message: `${draft.name.trim() || type.name} updated`, severity: 'success' });
      onClose();
    } catch (err) {
      setError(
        axios.isAxiosError(err) && typeof err.response?.data?.error === 'string'
          ? err.response.data.error
          : 'Could not save the changes. Please try again.',
      );
    }
  };

  return (
    <BottomSheet open onClose={onClose} ariaLabel={`Edit ${type.name}`}>
      <DialogTitle>Edit {type.name}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
          <Typography sx={{ fontSize: 13, color: COLORS.muted, lineHeight: 1.45 }}>
            Changing a rate affects future conversions and display only. Entries already logged keep
            their values. Units that goals use can&apos;t be renamed or removed.
          </Typography>
          <GoalTypeEditor draft={draft} onChange={setDraft} />
          {error && (
            <Typography role="alert" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.danger }}>
              {error}
            </Typography>
          )}
        </Box>
      </DialogContent>
      {/* Outside the scrolling content, so Save stays reachable as "+ Add unit" rows grow the form */}
      <DialogActions sx={{ px: 3, pb: 2.5, pt: 1.5 }}>
        <Button variant="outlined" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="contained" disabled={update.isPending} onClick={() => void save()}>
          Save changes
        </Button>
      </DialogActions>
    </BottomSheet>
  );
}

function ApprovedTypes({
  types,
  desktop,
  onEdit,
}: {
  types: Category[];
  desktop: boolean;
  onEdit: (type: Category) => void;
}) {
  if (desktop) {
    const cell = { py: 1.25, px: 0, fontSize: 14, textAlign: 'left' as const };
    return (
      <Box
        component="section"
        aria-label="Approved types"
        sx={{ ...CARD_SX, borderRadius: '22px', px: 2.5, py: 1, overflowX: 'auto' }}
      >
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
          <Box component="caption" sx={{ ...SECTION_LABEL_SX, textAlign: 'left', my: 1.5 }}>
            Approved types · {types.length}
          </Box>
          <thead>
            <Box
              component="tr"
              sx={{ color: COLORS.muted, '& th': { ...cell, fontSize: 12, fontWeight: 600 } }}
            >
              <th>Type</th>
              <th>Tracked as</th>
              <th>Units</th>
              <th>Goals this month</th>
              <Box component="th" sx={{ textAlign: 'right !important' }}>
                <Box component="span" sx={{ position: 'absolute', left: -9999 }}>
                  Actions
                </Box>
              </Box>
            </Box>
          </thead>
          <tbody>
            {types.map((t) => (
              <Box
                component="tr"
                key={t.id}
                sx={{ borderTop: `1px solid ${COLORS.divider}`, '& td': cell }}
              >
                <Box component="td" sx={{ fontWeight: 600 }}>
                  <Box
                    component="span"
                    sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.25 }}
                  >
                    <TypeBadge icon={t.icon} size={28} />
                    {t.name}
                  </Box>
                </Box>
                <td>{KIND_LABELS[t.goal_type]}</td>
                <Box component="td" sx={{ color: '#5E584F' }}>
                  {unitsSummary(t.units)}
                </Box>
                <td>{t.goals_this_month}</td>
                <Box component="td" sx={{ textAlign: 'right !important' }}>
                  <Button
                    size="small"
                    variant="outlined"
                    aria-label={`Edit ${t.name}`}
                    onClick={() => onEdit(t)}
                  >
                    Edit
                  </Button>
                </Box>
              </Box>
            ))}
          </tbody>
        </Box>
      </Box>
    );
  }

  return (
    <Box
      component="section"
      aria-label="Approved types"
      sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}
    >
      <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
        Approved types · {types.length}
      </Typography>
      <Box
        component="ul"
        sx={{
          ...CARD_SX,
          listStyle: 'none',
          m: 0,
          p: 0,
          '& > li + li': { borderTop: `1px solid ${COLORS.divider}` },
        }}
      >
        {types.map((t) => (
          <Box
            component="li"
            key={t.id}
            sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: '12px 12px 12px 16px' }}
          >
            <TypeBadge icon={t.icon} size={36} />
            <Box
              sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}
            >
              <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                {t.name}
              </Typography>
              <Typography component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                {KIND_LABELS[t.goal_type]} · {unitsSummary(t.units)}
              </Typography>
              <Typography component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                {t.goals_this_month} {t.goals_this_month === 1 ? 'goal' : 'goals'} this month
              </Typography>
            </Box>
            <Button
              size="small"
              variant="outlined"
              aria-label={`Edit ${t.name}`}
              onClick={() => onEdit(t)}
            >
              Edit
            </Button>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/** The "Goal types" tab of Manage group: proposals to review, and the approved types to edit. Admins only. */
export default function GoalTypesTab() {
  const { selectedUser } = useUserContext();
  const isDesktop = useIsDesktop();
  const requests = useGoalTypeRequests(true);
  const categories = useCategories(selectedUser?.group_id);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);

  const items = mergeRequests(requests.data);
  const selected = items.find((i) => i.key === selectedKey) ?? items[0];
  const types = categories.data ?? [];

  const waitingHeading = (
    <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
      Waiting for review
    </Typography>
  );

  const empty = (
    <Box sx={{ ...CARD_SX, p: 2 }}>
      <Typography sx={{ fontSize: 14, color: COLORS.muted }}>
        No goal types are waiting for review.
      </Typography>
    </Box>
  );

  const status = requests.isLoading ? (
    <CircularProgress size={22} />
  ) : requests.isError ? (
    <Alert severity="error">Could not load goal type requests.</Alert>
  ) : null;

  const approved = categories.isError ? (
    <Alert severity="error">Could not load the approved goal types.</Alert>
  ) : (
    <ApprovedTypes types={types} desktop={isDesktop} onEdit={setEditing} />
  );

  const editSheet = editing && (
    <EditTypeSheet key={editing.id} type={editing} onClose={() => setEditing(null)} />
  );

  if (isDesktop) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        {status}
        {requests.isSuccess && items.length === 0
          ? empty
          : items.length > 0 && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2.5, alignItems: 'flex-start' }}>
                <Box
                  component="nav"
                  aria-label="Waiting for review"
                  sx={{
                    flex: '1 1 260px',
                    minWidth: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                  }}
                >
                  {waitingHeading}
                  {items.map((item) => {
                    const current = item.key === selected?.key;
                    return (
                      <Box
                        key={item.key}
                        component="button"
                        type="button"
                        aria-current={current ? 'true' : undefined}
                        onClick={() => setSelectedKey(item.key)}
                        sx={{
                          textAlign: 'left',
                          cursor: 'pointer',
                          bgcolor: COLORS.surface,
                          border: current
                            ? `2px solid ${COLORS.ink}`
                            : `1px solid ${COLORS.border}`,
                          borderRadius: '16px',
                          p: current ? '11px 13px' : '12px 14px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 0.5,
                          color: COLORS.ink,
                          fontFamily: FONTS.body,
                        }}
                      >
                        <Box
                          component="span"
                          sx={{ fontSize: 12, fontWeight: 600, color: '#7A4F12' }}
                        >
                          {requestKindLabel(item)}
                        </Box>
                        <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                          {item.kind === 'unit'
                            ? `${item.req.name}${unitRequestRate(item.req) ? ` · ${unitRequestRate(item.req)}` : ''}`
                            : item.req.name}
                        </Box>
                        <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                          {requestMeta(item)}
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
                <Box sx={{ flex: '2 1 420px', minWidth: 0 }}>
                  {selected && <ReviewPanel key={selected.key} item={selected} />}
                </Box>
              </Box>
            )}
        {approved}
        {editSheet}
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      <Box
        component="section"
        aria-label="Waiting for review"
        sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}
      >
        {waitingHeading}
        {status}
        {requests.isSuccess && items.length === 0 && empty}
        {items.map((item) => (
          <Box
            key={item.key}
            component={RouterLink}
            to={reviewPath(item)}
            sx={{
              ...CARD_SX,
              p: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              textDecoration: 'none',
              color: COLORS.ink,
              minHeight: 44,
            }}
          >
            <Box
              component="span"
              sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}
            >
              <Box component="span" sx={{ fontSize: 12, fontWeight: 600, color: '#7A4F12' }}>
                {requestKindLabel(item)}
              </Box>
              <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                {item.kind === 'unit'
                  ? `${item.req.name}${unitRequestRate(item.req) ? ` · ${unitRequestRate(item.req)}` : ''}`
                  : item.req.name}
              </Box>
              <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                {requestMeta(item)}
              </Box>
            </Box>
            <Box sx={{ color: COLORS.muted, display: 'flex' }}>
              <ChevronRightIcon size={18} />
            </Box>
          </Box>
        ))}
      </Box>
      {approved}
      {editSheet}
    </Box>
  );
}
