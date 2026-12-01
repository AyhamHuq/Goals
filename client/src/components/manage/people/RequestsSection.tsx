import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Typography,
} from '@mui/material';
import { useApproveJoinRequest, useJoinRequests, useRejectJoinRequest } from '../../../hooks/useGroups';
import type { JoinRequestRow, UnclaimedProfile } from '../../../api/groups';
import { CARD_SX, COLORS, SECTION_LABEL_SX } from '../../../theme/tokens';
import { InitialAvatar } from '../../shared/ui';
import { useIsDesktop } from '../../shell/shell';
import { errorMessage } from '../errorMessage';

/** Pick which existing profile a requester should take over (keeping its goal history). */
function LinkProfileDialog({
  request,
  profiles,
  onClose,
  onLink,
}: {
  request: JoinRequestRow;
  profiles: UnclaimedProfile[];
  onClose: () => void;
  onLink: (profileId: string) => void;
}) {
  const isDesktop = useIsDesktop();
  const [profileId, setProfileId] = useState('');

  return (
    <Dialog open onClose={onClose} fullScreen={!isDesktop} fullWidth maxWidth="xs">
      <DialogTitle>Link {request.display_name} to an existing profile</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ mb: 2 }}>{request.email} will sign in as this profile and keep its goals and history.</DialogContentText>
        <FormControl fullWidth>
          <InputLabel id="link-profile-label">Existing profile</InputLabel>
          <Select labelId="link-profile-label" label="Existing profile" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {profiles.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.display_name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="outlined" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="contained" disabled={!profileId} onClick={() => onLink(profileId)}>
          Link and approve
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Pending join requests with Approve / Approve & link / Reject. Admins only. */
export default function RequestsSection({ desktop }: { desktop: boolean }) {
  const requests = useJoinRequests(true);
  const approve = useApproveJoinRequest();
  const reject = useRejectJoinRequest();
  const [linking, setLinking] = useState<JoinRequestRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, fallback: string) => {
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err, fallback));
    }
  };

  const busy = approve.isPending || reject.isPending;
  const list = requests.data?.requests ?? [];
  const unclaimed = requests.data?.unclaimed_profiles ?? [];

  return (
    <Box component="section" aria-label="Join requests" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5, display: 'flex', alignItems: 'center', gap: 1 }}>
        Join requests
        {list.length > 0 && (
          <Box component="span" sx={{ height: 22, minWidth: 22, px: '6px', boxSizing: 'border-box', borderRadius: '11px', bgcolor: COLORS.ink, color: '#FFFFFF', fontSize: 12, letterSpacing: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
            {list.length}
          </Box>
        )}
      </Typography>
      {requests.isLoading && <CircularProgress size={22} />}
      {requests.isError && <Alert severity="error">Could not load join requests.</Alert>}
      {requests.isSuccess && list.length === 0 && (
        <Box sx={{ ...CARD_SX, p: 2 }}>
          <Typography sx={{ fontSize: 14, color: COLORS.muted }}>No one is waiting to join.</Typography>
        </Box>
      )}
      {list.map((r) => (
        <Box key={r.id} component="article" sx={{ ...CARD_SX, p: 2, display: 'flex', flexDirection: desktop ? 'row' : 'column', flexWrap: 'wrap', alignItems: desktop ? 'center' : 'stretch', gap: 1.5 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flex: desktop ? '1 1 200px' : undefined }}>
            <InitialAvatar name={r.display_name} color={COLORS.faint} size={40} />
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
              <Typography sx={{ fontSize: 15, fontWeight: 600 }}>{r.display_name}</Typography>
              <Typography sx={{ fontSize: 13, color: COLORS.muted, overflowWrap: 'anywhere' }}>{r.email}</Typography>
            </Box>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button size="small" variant="outlined" disabled={busy} onClick={() => void run(() => reject.mutateAsync(r.id), 'Could not reject the request.')}>
              Reject
            </Button>
            {unclaimed.length > 0 && (
              <Button size="small" variant="outlined" disabled={busy} onClick={() => setLinking(r)}>
                Approve &amp; link to existing profile
              </Button>
            )}
            <Button
              size="small"
              variant="contained"
              disabled={busy}
              onClick={() => void run(() => approve.mutateAsync({ requestId: r.id }), 'Could not approve the request.')}
            >
              Approve as new member
            </Button>
          </Box>
        </Box>
      ))}
      {error && (
        <Alert severity="error" role="alert">
          {error}
        </Alert>
      )}
      {linking && (
        <LinkProfileDialog
          request={linking}
          profiles={unclaimed}
          onClose={() => setLinking(null)}
          onLink={(profileId) => {
            const request = linking;
            setLinking(null);
            void run(() => approve.mutateAsync({ requestId: request.id, linkUserId: profileId }), 'Could not link that profile.');
          }}
        />
      )}
    </Box>
  );
}
