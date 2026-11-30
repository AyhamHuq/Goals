import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Paper, TextField, Typography } from '@mui/material';
import AuthShell from '../auth/AuthShell';
import { authCardSx, primaryButtonSx } from './authCard';
import { useUserContext } from '../../context/UserContext';
import { useSignOut } from '../../hooks/useSignOut';
import { useCreateGroup, useRequestToJoin } from '../../hooks/useGroups';
import { lookupGroup, GroupPreview } from '../../api/groups';
import { forgetInviteCode } from '../../utils/pendingInvite';

type Step = 'choose' | 'create' | 'join';

function httpStatus(err: unknown): number | undefined {
  return axios.isAxiosError(err) ? err.response?.status : undefined;
}

/**
 * Shown to someone who is signed in but not in a group: start a new group, or ask to join an
 * existing one with its invite code. `initialCode` (from a /join/:code link) opens the join step
 * with the code already looked up.
 */
export default function OnboardingScreen({ initialCode }: { initialCode?: string }) {
  const { authUser, refreshMe } = useUserContext();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const createGroup = useCreateGroup();
  const requestToJoin = useRequestToJoin();

  const [step, setStep] = useState<Step>(initialCode ? 'join' : 'choose');
  const [groupName, setGroupName] = useState('');
  const [displayName, setDisplayName] = useState(authUser?.name ?? '');
  const [code, setCode] = useState(initialCode ?? '');
  const [preview, setPreview] = useState<GroupPreview | null>(null);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lookUp = async (value: string) => {
    setError(null);
    setPreview(null);
    setLooking(true);
    try {
      setPreview(await lookupGroup(value));
    } catch (err) {
      setError(
        httpStatus(err) === 404
          ? "That invite code doesn't match any group. Check it with whoever invited you."
          : 'Could not check that code. Please try again.',
      );
    } finally {
      setLooking(false);
    }
  };

  // Arriving from an invite link: show the group straight away
  useEffect(() => {
    if (initialCode) void lookUp(initialCode);
  }, [initialCode]);

  const goTo = (next: Step) => {
    setError(null);
    if (next === 'choose') forgetInviteCode(); // backing out of an invite link drops its code
    setStep(next);
  };

  /** A 409 means the server already moved us on (a profile, or a pending request): re-route. */
  const failed = (err: unknown, fallback: string) => {
    if (httpStatus(err) === 409) {
      void refreshMe();
      return;
    }
    setError(fallback);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createGroup.mutateAsync({ name: groupName.trim(), displayName: displayName.trim() });
      forgetInviteCode();
      await refreshMe();
      navigate('/', { replace: true }); // "/" sends a member to the dashboard
    } catch (err) {
      failed(err, 'Could not create the group. Please try again.');
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!preview) {
      void lookUp(code);
      return;
    }
    setError(null);
    try {
      await requestToJoin.mutateAsync({ code, displayName: displayName.trim() });
      forgetInviteCode();
      await refreshMe();
    } catch (err) {
      failed(
        err,
        httpStatus(err) === 404
          ? 'That invite code is no longer valid. Ask for a new link.'
          : 'Could not send your request. Please try again.',
      );
    }
  };

  const errorAlert = error && (
    <Alert severity="error" role="alert">
      {error}
    </Alert>
  );

  if (step === 'create') {
    const busy = createGroup.isPending;
    return (
      <AuthShell title="Create a group" subtitle="You'll be its admin and can invite everyone else.">
        <Paper elevation={0} sx={authCardSx} component="form" onSubmit={handleCreate}>
          <TextField
            label="Group name"
            placeholder="The Smiths"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            autoFocus
            fullWidth
            inputProps={{ maxLength: 100 }}
          />
          <TextField
            label="Your name"
            helperText="How the others in the group will see you"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            fullWidth
            inputProps={{ maxLength: 100 }}
          />
          {errorAlert}
          <Button
            type="submit"
            variant="contained"
            size="large"
            disabled={busy || !groupName.trim() || !displayName.trim()}
            sx={primaryButtonSx}
          >
            {busy ? 'Creating…' : 'Create group'}
          </Button>
          <Button onClick={() => goTo('choose')} disabled={busy}>
            Back
          </Button>
        </Paper>
      </AuthShell>
    );
  }

  if (step === 'join') {
    const busy = requestToJoin.isPending;
    return (
      <AuthShell title="Join a group" subtitle="Enter the invite code you were given.">
        <Paper elevation={0} sx={authCardSx} component="form" onSubmit={handleJoin}>
          <TextField
            label="Invite code"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setPreview(null); // a different code means a different group
            }}
            autoFocus={!initialCode}
            autoCapitalize="characters"
            autoComplete="off"
            fullWidth
            inputProps={{ maxLength: 32, style: { letterSpacing: '0.15em', textTransform: 'uppercase' } }}
          />

          {preview && (
            <>
              <Alert severity="success" icon={false} role="status">
                <strong>{preview.name}</strong>
                <br />
                {preview.member_count} {preview.member_count === 1 ? 'member' : 'members'}
              </Alert>
              <TextField
                label="Your name"
                helperText="How the group will see you. An admin approves your request."
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                fullWidth
                inputProps={{ maxLength: 100 }}
              />
            </>
          )}

          {errorAlert}

          {preview ? (
            <Button
              type="submit"
              variant="contained"
              size="large"
              disabled={busy || !displayName.trim()}
              sx={primaryButtonSx}
            >
              {busy ? 'Sending…' : 'Send request'}
            </Button>
          ) : (
            <Button
              type="submit"
              variant="contained"
              size="large"
              disabled={looking || !code.trim()}
              sx={primaryButtonSx}
            >
              {looking ? 'Checking…' : 'Continue'}
            </Button>
          )}
          <Button onClick={() => goTo('choose')} disabled={busy}>
            Back
          </Button>
        </Paper>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Welcome" subtitle="Goals are better together.">
      <Paper elevation={0} sx={authCardSx}>
        <Button variant="contained" size="large" onClick={() => goTo('create')} sx={primaryButtonSx}>
          Create a group
        </Button>
        <Button
          variant="outlined"
          size="large"
          onClick={() => goTo('join')}
          sx={{ py: 1.5, fontWeight: 800, borderRadius: 3 }}
        >
          Join with an invite code
        </Button>
        <Typography variant="body2" color="text.secondary" align="center">
          Already part of a group on Family Goals? Use the claim link your admin sent you.
        </Typography>
        <Box sx={{ display: 'grid', gap: 1, justifyItems: 'center' }}>
          {authUser && (
            <Typography variant="caption" color="text.secondary">
              Signed in as {authUser.email}
            </Typography>
          )}
          <Button size="small" onClick={() => void signOut()}>
            Sign out
          </Button>
        </Box>
      </Paper>
    </AuthShell>
  );
}
