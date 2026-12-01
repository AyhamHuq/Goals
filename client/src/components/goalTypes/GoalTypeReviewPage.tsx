import React from 'react';
import { Link as RouterLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Box, CircularProgress, IconButton, Typography } from '@mui/material';
import { useGoalTypeRequests } from '../../hooks/useCategories';
import { useUserContext } from '../../context/UserContext';
import { COLORS, EYEBROW_SX, FONTS } from '../../theme/tokens';
import { BackIcon, ChevronRightIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';
import { ReviewActions } from './GoalTypesTab';
import RequestReviewBody, { ProposerLine } from './RequestReviewBody';
import {
  MEMBERS_TYPES_TAB,
  RequestItem,
  mergeRequests,
  reviewPath,
  unitRequestRate,
} from './requests';
import { useRequestReview } from './useRequestReview';

function NextRequestCard({ item }: { item: RequestItem }) {
  const rate = item.kind === 'unit' ? unitRequestRate(item.req) : null;
  const who = item.req.proposed_by?.display_name ?? 'Someone';
  return (
    <Box
      component={RouterLink}
      to={reviewPath(item)}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        bgcolor: COLORS.surface,
        border: `1px solid ${COLORS.border}`,
        borderRadius: '16px',
        p: '12px 14px',
        textDecoration: 'none',
        color: COLORS.ink,
        minHeight: 44,
      }}
    >
      <Box
        component="span"
        sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}
      >
        <Box component="span" sx={{ fontSize: 12, fontWeight: 600, color: COLORS.muted }}>
          Next request
        </Box>
        <Box component="span" sx={{ fontSize: 14, fontWeight: 600 }}>
          {item.kind === 'type'
            ? `${who} · new type “${item.req.name}”`
            : `${who} · new unit “${item.req.name}” on ${item.req.category.name}`}
        </Box>
        {rate && (
          <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
            {rate}
          </Box>
        )}
      </Box>
      <Box sx={{ color: COLORS.muted, display: 'flex' }}>
        <ChevronRightIcon size={18} />
      </Box>
    </Box>
  );
}

function ReviewScreen({
  item,
  index,
  items,
}: {
  item: RequestItem;
  index: number;
  items: RequestItem[];
}) {
  const navigate = useNavigate();
  const review = useRequestReview(item);
  const next = items.length > 1 ? items[(index + 1) % items.length] : null;

  // After a decision, go on to the next request, or back to the group when none are left
  const afterDecision = items[index + 1] ?? items[index - 1];
  const done = (ok: boolean) => {
    if (ok)
      navigate(afterDecision ? reviewPath(afterDecision) : MEMBERS_TYPES_TAB, { replace: true });
  };

  const title =
    item.kind === 'type'
      ? `New type: ${item.req.name}`
      : `New unit: ${item.req.name} on ${item.req.category.name}`;

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 2.25,
        pb: 'calc(110px + env(safe-area-inset-bottom, 0px))',
      }}
    >
      <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <IconButton
          aria-label="Back to group"
          onClick={() => navigate(MEMBERS_TYPES_TAB)}
          sx={{ width: 44, height: 44, ml: -1.25 }}
        >
          <BackIcon />
        </IconButton>
        <Box sx={{ display: 'flex', flexDirection: 'column' }}>
          <Box component="span" sx={EYEBROW_SX}>
            Goal type requests · {index + 1} of {items.length}
          </Box>
          <Typography
            component="h1"
            variant="h4"
            sx={{ fontSize: 24, lineHeight: 1.2, fontFamily: FONTS.display }}
          >
            {title}
          </Typography>
        </Box>
      </Box>

      <ProposerLine item={item} />
      <RequestReviewBody item={item} review={review} desktop={false} />
      {next && <NextRequestCard item={next} />}

      <Box
        sx={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 1100,
          bgcolor: COLORS.bg,
          borderTop: `1px solid ${COLORS.border}`,
          pt: 1.5,
          pb: 'calc(28px + env(safe-area-inset-bottom, 0px))',
        }}
      >
        <Box sx={{ maxWidth: 560, mx: 'auto', px: 2.5 }}>
          <ReviewActions
            fullWidth
            busy={review.busy}
            approveLabel={review.edited ? 'Approve with changes' : 'Approve'}
            onReject={() => void review.reject().then(done)}
            onApprove={() => void review.approve().then(done)}
          />
        </Box>
      </Box>
    </Box>
  );
}

/** /members/types/:kind/:id - phone: review one goal type or unit request in full, "1 of N". */
export default function GoalTypeReviewPage() {
  const { kind, id } = useParams();
  const isDesktop = useIsDesktop();
  const { selectedUser } = useUserContext();
  const isAdmin = selectedUser?.role === 'admin';
  const requests = useGoalTypeRequests(isAdmin);

  if (!isAdmin || isDesktop) return <Navigate to={MEMBERS_TYPES_TAB} replace />;
  if (requests.isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  const items = mergeRequests(requests.data);
  const index = items.findIndex((i) => i.key === `${kind}:${id}`);
  // Already decided (by this admin or another), or the link is stale
  if (index === -1) return <Navigate to={MEMBERS_TYPES_TAB} replace />;

  return <ReviewScreen key={items[index].key} item={items[index]} index={index} items={items} />;
}
