import React, { useState } from 'react';
import { Alert, Button, Snackbar } from '@mui/material';
import LinkIcon from '@mui/icons-material/Link';
import { createClaimLink } from '../../api/admin';

interface Feedback {
  severity: 'success' | 'error';
  message: string;
}

/**
 * Issues a fresh one-time claim link for a profile and copies it to the clipboard, so the
 * admin can text it to that person. Each click mints a new link.
 */
export default function ClaimLinkButton({
  userId,
  displayName,
  claimed,
}: {
  userId: string;
  displayName: string;
  claimed: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation(); // rows and cards navigate to the user detail page
    setBusy(true);
    try {
      const url = await createClaimLink(userId);
      try {
        await navigator.clipboard.writeText(url);
        setFeedback({ severity: 'success', message: `Claim link for ${displayName} copied` });
      } catch {
        // Clipboard needs a secure context and a user gesture; fall back to a manual copy.
        window.prompt(`Copy the claim link for ${displayName}`, url);
      }
    } catch {
      setFeedback({ severity: 'error', message: 'Could not create a claim link' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        startIcon={<LinkIcon />}
        disabled={busy}
        onClick={handleClick}
        aria-label={`Copy claim link for ${displayName}`}
        sx={{ whiteSpace: 'nowrap', minHeight: 36 }}
      >
        {claimed ? 'Re-issue link' : 'Copy claim link'}
      </Button>
      <Snackbar
        open={feedback !== null}
        autoHideDuration={4000}
        onClose={() => setFeedback(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        onClick={(e) => e.stopPropagation()}
      >
        {feedback ? (
          <Alert severity={feedback.severity} onClose={() => setFeedback(null)} variant="filled">
            {feedback.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </>
  );
}
