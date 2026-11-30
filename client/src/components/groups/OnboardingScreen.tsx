import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { Alert, Box, Button, ButtonBase, IconButton, TextField, Typography } from '@mui/material';
import AuthShell from '../auth/AuthShell';
import { primaryButtonSx } from './authCard';
import { useUserContext } from '../../context/UserContext';
import { useSignOut } from '../../hooks/useSignOut';
import { useCreateGroup, useRequestToJoin } from '../../hooks/useGroups';
import { lookupGroup, GroupPreview } from '../../api/groups';
import { forgetInviteCode } from '../../utils/pendingInvite';
import { CARD_SX, COLORS, FONTS } from '../../theme/tokens';
import { BackIcon, ChevronRightIcon, LogoMark, PlusIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';

type Step = 'choose' | 'create' | 'join';

function httpStatus(err: unknown): number | undefined {
  return axios.isAxiosError(err) ? err.response?.status : undefined;
}

const CLAIM_HINT = 'Already part of a group on Family Goals? Use the claim link your admin sent you.';

function KeyIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="12" r="4" />
      <path d="M12 12h9M18 12v3M21 12v2" />
    </svg>
  );
}

function OptionBadge({ kind }: { kind: 'create' | 'join' }) {
  const tint = kind === 'create' ? { bg: COLORS.successTint.bg, fg: COLORS.successTint.fg } : { bg: COLORS.challenge.bg, fg: COLORS.challenge.icon };
  return (
    <Box component="span" aria-hidden="true" sx={{ width: 48, height: 48, flexShrink: 0, borderRadius: '16px', bgcolor: tint.bg, color: tint.fg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {kind === 'create' ? <PlusIcon size={22} /> : <KeyIcon />}
    </Box>
  );
}

/** A big tappable card on the welcome step. */
function OptionCard({ kind, title, description, onClick }: { kind: 'create' | 'join'; title: string; description: string; onClick: () => void }) {
  const descId = `onboarding-${kind}-desc`;
  return (
    <ButtonBase
      onClick={onClick}
      aria-label={title}
      aria-describedby={descId}
      sx={{ ...CARD_SX, p: 2.5, display: 'flex', gap: 2, alignItems: 'center', textAlign: 'left', fontFamily: FONTS.body, color: COLORS.ink, '&:hover': { borderColor: COLORS.control } }}
    >
      <OptionBadge kind={kind} />
      <Box component="span" sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Box component="span" sx={{ fontSize: 17, fontWeight: 600 }}>{title}</Box>
        <Box component="span" id={descId} sx={{ fontSize: 14, color: COLORS.muted, lineHeight: 1.4 }}>{description}</Box>
      </Box>
      <Box component="span" sx={{ color: COLORS.muted, display: 'flex' }}>
        <ChevronRightIcon size={18} />
      </Box>
    </ButtonBase>
  );
}

/**
 * Shown to someone who is signed in but not in a group: start a new group, or ask to join an
 * existing one with its invite code. `initialCode` (from a /join/:code link) opens the join step
 * with the code already looked up. Desktop shows both forms side by side.
 */
export default function OnboardingScreen({ initialCode }: { initialCode?: string }) {
  const { authUser, refreshMe } = useUserContext();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  const createGroup = useCreateGroup();
  const requestToJoin = useRequestToJoin();

  const [step, setStep] = useState<Step>(initialCode ? 'join' : 'choose');
  const [groupName, setGroupName] = useState('');
  const [displayName, setDisplayName] = useState(authUser?.name ?? '');
  const [code, setCode] = useState(initialCode ?? '');
  const [preview, setPreview] = useState<GroupPreview | null>(null);
  const [looking, setLooking] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const lookUp = async (value: string) => {
    setJoinError(null);
    setPreview(null);
    setLooking(true);
    try {
      setPreview(await lookupGroup(value));
    } catch (err) {
      setJoinError(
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
    setCreateError(null);
    setJoinError(null);
    if (next === 'choose') forgetInviteCode(); // backing out of an invite link drops its code
    setStep(next);
  };

  /** A 409 means the server already moved us on (a profile, or a pending request): re-route. */
  const failed = (err: unknown, fallback: string, setError: (e: string) => void) => {
    if (httpStatus(err) === 409) {
      void refreshMe();
      return;
    }
    setError(fallback);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    try {
      await createGroup.mutateAsync({ name: groupName.trim(), displayName: displayName.trim() });
      forgetInviteCode();
      await refreshMe();
      navigate('/', { replace: true }); // "/" sends a member to the dashboard
    } catch (err) {
      failed(err, 'Could not create the group. Please try again.', setCreateError);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!preview) {
      void lookUp(code);
      return;
    }
    setJoinError(null);
    try {
      await requestToJoin.mutateAsync({ code, displayName: displayName.trim() });
      forgetInviteCode();
      await refreshMe();
    } catch (err) {
      failed(
        err,
        httpStatus(err) === 404 ? 'That invite code is no longer valid. Ask for a new link.' : 'Could not send your request. Please try again.',
        setJoinError,
      );
    }
  };

  const errorAlert = (error: string | null) =>
    error && (
      <Alert severity="error" role="alert">
        {error}
      </Alert>
    );

  const createBusy = createGroup.isPending;
  const createFields = (
    <>
      <TextField
        label="Group name"
        placeholder="The Smiths"
        value={groupName}
        onChange={(e) => setGroupName(e.target.value)}
        autoFocus={!isDesktop}
        fullWidth
        InputLabelProps={{ shrink: true }}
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
      {errorAlert(createError)}
      <Button type="submit" variant="contained" size="large" disabled={createBusy || !groupName.trim() || !displayName.trim()} sx={primaryButtonSx}>
        {createBusy ? 'Creating…' : 'Create group'}
      </Button>
    </>
  );

  const joinBusy = requestToJoin.isPending;
  const joinFields = (
    <>
      <TextField
        label="Invite code"
        value={code}
        onChange={(e) => {
          setCode(e.target.value);
          setPreview(null); // a different code means a different group
        }}
        autoFocus={!initialCode && !isDesktop}
        autoCapitalize="characters"
        autoComplete="off"
        fullWidth
        inputProps={{ maxLength: 32, style: { letterSpacing: '0.12em', textTransform: 'uppercase', fontFamily: FONTS.display, fontSize: 20 } }}
      />
      {preview && (
        <>
          <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: '12px 14px', borderRadius: '14px', bgcolor: COLORS.successTint.bg, color: COLORS.successTint.fg, fontSize: 14 }}>
            <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
              <strong>{preview.name}</strong>
              <span>
                {preview.member_count} {preview.member_count === 1 ? 'member' : 'members'}
              </span>
            </Box>
          </Box>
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
      {errorAlert(joinError)}
      {preview ? (
        <Button type="submit" variant={isDesktop ? 'outlined' : 'contained'} size="large" disabled={joinBusy || !displayName.trim()} sx={primaryButtonSx}>
          {joinBusy ? 'Sending…' : 'Send request'}
        </Button>
      ) : (
        <Button type="submit" variant={isDesktop ? 'outlined' : 'contained'} size="large" disabled={looking || !code.trim()} sx={primaryButtonSx}>
          {looking ? 'Checking…' : 'Continue'}
        </Button>
      )}
    </>
  );

  // ── Desktop: both forms side by side ────────────────────────────────────────
  if (isDesktop) {
    const card = (kind: 'create' | 'join', title: string, description: string, onSubmit: (e: React.FormEvent) => void, fields: React.ReactNode) => (
      <Box component="form" aria-label={title} onSubmit={onSubmit} noValidate sx={{ ...CARD_SX, borderRadius: '24px', p: 3.5, display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        <Box sx={{ display: 'flex', gap: 1.75, alignItems: 'center' }}>
          <OptionBadge kind={kind} />
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <Typography component="h2" sx={{ fontSize: 20, fontWeight: 600 }}>{title}</Typography>
            <Typography component="span" sx={{ fontSize: 14, color: COLORS.muted }}>{description}</Typography>
          </Box>
        </Box>
        {fields}
      </Box>
    );
    return (
      <Box sx={{ minHeight: '100vh', bgcolor: COLORS.bg, display: 'flex', flexDirection: 'column' }}>
        <Box component="header" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 5, py: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
            <LogoMark />
            <Typography component="span" sx={{ fontFamily: FONTS.display, fontSize: 17, fontWeight: 600 }}>Family Goals</Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 14 }}>
            {authUser && <Typography component="span" sx={{ fontSize: 14, color: COLORS.muted }}>Signed in as {authUser.email}</Typography>}
            <Button variant="text" size="small" onClick={() => void signOut()}>Sign out</Button>
          </Box>
        </Box>
        <Box component="main" sx={{ flex: 1, width: '100%', maxWidth: 1040, mx: 'auto', px: 3, pt: 5, pb: 7, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, alignItems: 'center', textAlign: 'center' }}>
            <Typography component="h1" sx={{ fontFamily: FONTS.display, fontSize: 44, fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 1.1 }}>
              Welcome
            </Typography>
            <Typography sx={{ fontSize: 17, color: COLORS.muted }}>Goals are better together. Start a group or join one.</Typography>
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 2.5, alignItems: 'start' }}>
            {card('create', 'Create a group', "You'll be its admin and can invite everyone else.", handleCreate, createFields)}
            {card('join', 'Join with an invite code', 'An admin approves your request.', handleJoin, joinFields)}
          </Box>
          <Typography sx={{ fontSize: 14, color: COLORS.muted, textAlign: 'center' }}>{CLAIM_HINT}</Typography>
        </Box>
      </Box>
    );
  }

  // ── Phones: one step at a time ──────────────────────────────────────────────
  const backButton = (busy: boolean) => (
    <IconButton aria-label="Back" onClick={() => goTo('choose')} disabled={busy} sx={{ width: 44, height: 44, ml: -1.25, alignSelf: 'flex-start' }}>
      <BackIcon />
    </IconButton>
  );

  if (step === 'create') {
    return (
      <AuthShell title="Create a group" subtitle="You'll be its admin and can invite everyone else.">
        {backButton(createBusy)}
        <Box component="form" onSubmit={handleCreate} noValidate sx={{ display: 'grid', gap: 2.5 }}>
          {createFields}
        </Box>
      </AuthShell>
    );
  }

  if (step === 'join') {
    return (
      <AuthShell title="Join a group" subtitle="Enter the invite code you were given.">
        {backButton(joinBusy)}
        <Box component="form" onSubmit={handleJoin} noValidate sx={{ display: 'grid', gap: 2.5 }}>
          {joinFields}
        </Box>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Welcome" subtitle="Goals are better together. Start a group or join one.">
      <Box sx={{ display: 'grid', gap: 1.5 }}>
        <OptionCard kind="create" title="Create a group" description="You'll be its admin and can invite everyone else." onClick={() => goTo('create')} />
        <OptionCard kind="join" title="Join with an invite code" description="Someone in your family shared a code or link." onClick={() => goTo('join')} />
      </Box>
      <Typography sx={{ fontSize: 13, color: COLORS.muted, lineHeight: 1.5, textAlign: 'center' }}>{CLAIM_HINT}</Typography>
      <Box sx={{ display: 'grid', gap: 0.5, justifyItems: 'center' }}>
        {authUser && (
          <Typography variant="caption" color="text.secondary">
            Signed in as {authUser.email}
          </Typography>
        )}
        <Button size="small" variant="text" onClick={() => void signOut()}>
          Sign out
        </Button>
      </Box>
    </AuthShell>
  );
}
