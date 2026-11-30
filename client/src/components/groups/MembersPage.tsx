import React, { useState } from 'react';
import axios from 'axios';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import IosShareIcon from '@mui/icons-material/IosShare';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useUserContext } from '../../context/UserContext';
import { useToast } from '../Toast';
import {
  useApproveJoinRequest,
  useCurrentGroup,
  useJoinRequests,
  useRegenerateInviteCode,
  useRejectJoinRequest,
  useSetMemberRole,
} from '../../hooks/useGroups';
import type { GroupMember, JoinRequestRow, UnclaimedProfile } from '../../api/groups';

function errorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err) && typeof err.response?.data?.error === 'string') {
    return err.response.data.error;
  }
  return fallback;
}

const sectionTitleSx = {
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  fontSize: '0.7rem',
  fontWeight: 700,
  color: 'text.secondary',
  mb: 1,
} as const;

/** The invite link with Copy / Share / Regenerate. Admins only. */
function InviteSection({ code }: { code: string }) {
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
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
      <Typography sx={sectionTitleSx}>Invite link</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Anyone with this link can ask to join. You approve each request.
      </Typography>
      <Box
        data-testid="invite-link"
        sx={{
          p: 1.25,
          borderRadius: 2,
          bgcolor: 'action.hover',
          fontFamily: 'monospace',
          fontSize: '0.85rem',
          wordBreak: 'break-all',
          mb: 1.5,
        }}
      >
        {link}
      </Box>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Button variant="contained" startIcon={<ContentCopyIcon />} onClick={() => void copy()}>
          Copy
        </Button>
        {canShare && (
          <Button variant="outlined" startIcon={<IosShareIcon />} onClick={() => void share()}>
            Share
          </Button>
        )}
        <Button
          variant="text"
          color="inherit"
          startIcon={<RefreshIcon />}
          disabled={regenerate.isPending}
          onClick={() => setConfirmOpen(true)}
        >
          Regenerate
        </Button>
      </Stack>
      {error && (
        <Alert severity="error" role="alert" sx={{ mt: 1.5 }}>
          {error}
        </Alert>
      )}

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)}>
        <DialogTitle>Create a new invite link?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            The current link and code stop working. People already in the group are not affected.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={() => void confirmRegenerate()}>
            Create new link
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}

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
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const [profileId, setProfileId] = useState('');

  return (
    <Dialog open onClose={onClose} fullScreen={fullScreen} fullWidth maxWidth="xs">
      <DialogTitle>Link {request.display_name} to an existing profile</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ mb: 2 }}>
          {request.email} will sign in as this profile and keep its goals and history.
        </DialogContentText>
        <FormControl fullWidth>
          <InputLabel id="link-profile-label">Existing profile</InputLabel>
          <Select
            labelId="link-profile-label"
            label="Existing profile"
            value={profileId}
            onChange={(e) => setProfileId(e.target.value)}
          >
            {profiles.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.display_name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={!profileId} onClick={() => onLink(profileId)}>
          Link and approve
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Pending join requests with Approve / Approve & link / Reject. Admins only. */
function RequestsSection() {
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
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
      <Typography sx={sectionTitleSx}>Join requests</Typography>
      {requests.isLoading && <CircularProgress size={22} />}
      {requests.isError && <Alert severity="error">Could not load join requests.</Alert>}
      {requests.isSuccess && list.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          No one is waiting to join.
        </Typography>
      )}
      <Stack spacing={1.5}>
        {list.map((r) => (
          <Box key={r.id} sx={{ p: 1.5, borderRadius: 2, bgcolor: 'action.hover' }}>
            <Typography fontWeight={700}>{r.display_name}</Typography>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.25 }}>
              {r.email}
            </Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Button
                size="small"
                variant="contained"
                disabled={busy}
                onClick={() =>
                  void run(() => approve.mutateAsync({ requestId: r.id }), 'Could not approve the request.')
                }
              >
                Approve as new member
              </Button>
              {unclaimed.length > 0 && (
                <Button size="small" variant="outlined" disabled={busy} onClick={() => setLinking(r)}>
                  Approve &amp; link to existing profile
                </Button>
              )}
              <Button
                size="small"
                color="error"
                disabled={busy}
                onClick={() => void run(() => reject.mutateAsync(r.id), 'Could not reject the request.')}
              >
                Reject
              </Button>
            </Stack>
          </Box>
        ))}
      </Stack>
      {error && (
        <Alert severity="error" role="alert" sx={{ mt: 1.5 }}>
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
            void run(
              () => approve.mutateAsync({ requestId: request.id, linkUserId: profileId }),
              'Could not link that profile.',
            );
          }}
        />
      )}
    </Paper>
  );
}

function MemberRow({
  member,
  isMe,
  isAdminView,
  isLastAdmin,
  onRoleChange,
  busy,
}: {
  member: GroupMember;
  isMe: boolean;
  isAdminView: boolean;
  isLastAdmin: boolean;
  onRoleChange: (role: 'admin' | 'member') => void;
  busy: boolean;
}) {
  const isAdmin = member.role === 'admin';
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1 }}>
      <Avatar sx={{ bgcolor: member.avatar_color, fontWeight: 800 }}>
        {member.display_name[0]?.toUpperCase()}
      </Avatar>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography fontWeight={700} noWrap>
          {member.display_name}
          {isMe && (
            <Typography component="span" variant="body2" color="text.secondary">
              {' '}
              (you)
            </Typography>
          )}
        </Typography>
        {!member.claimed && (
          <Typography variant="caption" color="text.secondary">
            Hasn&apos;t signed in yet
          </Typography>
        )}
      </Box>
      {isAdmin && <Chip size="small" color="primary" label="Admin" />}
      {isAdminView && (
        <Button
          size="small"
          disabled={busy || (isAdmin && isLastAdmin)}
          onClick={() => onRoleChange(isAdmin ? 'member' : 'admin')}
          aria-label={`${isAdmin ? 'Remove admin from' : 'Make admin'} ${member.display_name}`}
          title={isAdmin && isLastAdmin ? 'A group needs at least one admin' : undefined}
        >
          {isAdmin ? 'Remove admin' : 'Make admin'}
        </Button>
      )}
    </Box>
  );
}

/** /members - who is in the group; admins also get the invite link, join requests and roles. */
export default function MembersPage() {
  const { selectedUser } = useUserContext();
  const group = useCurrentGroup();
  const setRole = useSetMemberRole();
  const [error, setError] = useState<string | null>(null);

  const isAdmin = selectedUser?.role === 'admin';

  if (group.isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress />
      </Box>
    );
  }
  if (group.isError || !group.data) {
    return <Alert severity="error">Could not load your group. Please try again.</Alert>;
  }

  const { name, members, invite_code } = group.data;
  const adminCount = members.filter((m) => m.role === 'admin').length;

  const changeRole = async (member: GroupMember, role: 'admin' | 'member') => {
    setError(null);
    try {
      await setRole.mutateAsync({ memberId: member.id, role });
    } catch (err) {
      setError(errorMessage(err, 'Could not change that role.'));
    }
  };

  return (
    <Stack spacing={2} sx={{ maxWidth: 640, mx: 'auto' }}>
      <Box>
        <Typography variant="h5" component="h1" fontWeight={800}>
          {name}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {members.length} {members.length === 1 ? 'member' : 'members'}
        </Typography>
      </Box>

      {isAdmin && invite_code && <InviteSection code={invite_code} />}
      {isAdmin && <RequestsSection />}

      <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
        <Typography sx={sectionTitleSx}>Members</Typography>
        {members.map((m) => (
          <MemberRow
            key={m.id}
            member={m}
            isMe={m.id === selectedUser?.id}
            isAdminView={isAdmin}
            isLastAdmin={adminCount <= 1}
            busy={setRole.isPending}
            onRoleChange={(role) => void changeRole(m, role)}
          />
        ))}
        {error && (
          <Alert severity="error" role="alert" sx={{ mt: 1.5 }}>
            {error}
          </Alert>
        )}
      </Paper>
    </Stack>
  );
}
