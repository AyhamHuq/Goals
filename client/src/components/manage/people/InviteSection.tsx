import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Typography,
} from '@mui/material';
import { useToast } from '../../Toast';
import { useRegenerateInviteCode } from '../../../hooks/useGroups';
import { CARD_SX, COLORS, FONTS } from '../../../theme/tokens';
import { errorMessage } from '../errorMessage';

/** The invite link with Copy / Share / New link. Admins only. */
export default function InviteSection({ code, desktop }: { code: string; desktop: boolean }) {
  const { showToast } = useToast();
  const regenerate = useRegenerateInviteCode();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const link = `${window.location.origin}/join/${code}`;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      showToast({ message: 'Invite link copied' });
    } catch {
      // Clipboard needs a secure context and a user gesture; fall back to a manual copy.
      window.prompt('Copy the invite link', link);
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: 'Join my group on Family Goals', url: link });
    } catch {
      /* the share sheet was dismissed */
    }
  };

  const confirmRegenerate = async () => {
    setError(null);
    setConfirmOpen(false);
    try {
      await regenerate.mutateAsync();
      showToast({ message: 'New invite link created' });
    } catch (err) {
      setError(errorMessage(err, 'Could not create a new link. Please try again.'));
    }
  };

  return (
    <Box component="section" aria-label="Invite link" sx={{ ...CARD_SX, borderRadius: desktop ? '22px' : '20px', p: desktop ? 2.5 : 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Typography component="h2" sx={{ fontSize: desktop ? 17 : 15, fontWeight: 600 }}>
          Invite link
        </Typography>
        <Typography sx={{ fontSize: desktop ? 14 : 13, color: COLORS.muted, lineHeight: 1.45 }}>
          Anyone with this link can ask to join. You approve each request.
        </Typography>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 48, pl: 1.75, pr: 0.75, py: 0.5, borderRadius: '14px', bgcolor: COLORS.bg, border: '1px dashed #D3CFC6' }}>
        <Box data-testid="invite-link" sx={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {link}
        </Box>
        <Button variant="contained" size="small" onClick={() => void copy()} sx={{ flexShrink: 0 }}>
          Copy
        </Button>
      </Box>
      {desktop && (
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, fontSize: 13, color: COLORS.muted }}>
          Code
          <Box component="span" sx={{ fontFamily: FONTS.display, fontSize: 20, fontWeight: 600, letterSpacing: '0.12em', color: COLORS.ink }}>
            {code}
          </Box>
        </Box>
      )}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', ...(desktop ? { borderTop: `1px solid ${COLORS.divider}`, pt: 1.75 } : {}) }}>
        {canShare && (
          <Button variant="outlined" onClick={() => void share()} sx={{ flex: desktop ? undefined : 1 }}>
            Share
          </Button>
        )}
        <Button variant="outlined" disabled={regenerate.isPending} onClick={() => setConfirmOpen(true)} sx={{ flex: desktop ? undefined : 1 }}>
          New link
        </Button>
      </Box>
      {desktop && (
        <Typography sx={{ fontSize: 12, color: COLORS.muted, lineHeight: 1.45, mt: -0.5 }}>
          A new link stops the current link and code from working. People already in the group are not affected.
        </Typography>
      )}
      {error && (
        <Alert severity="error" role="alert">
          {error}
        </Alert>
      )}

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)}>
        <DialogTitle>Create a new invite link?</DialogTitle>
        <DialogContent>
          <DialogContentText>The current link and code stop working. People already in the group are not affected.</DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button variant="outlined" onClick={() => setConfirmOpen(false)}>
            Cancel
          </Button>
          <Button variant="contained" onClick={() => void confirmRegenerate()}>
            Create new link
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
