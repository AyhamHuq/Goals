import React, { useState } from 'react';
import axios from 'axios';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Typography,
} from '@mui/material';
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
import { CARD_SX, COLORS, EYEBROW_SX, FONTS, SECTION_LABEL_SX } from '../../theme/tokens';
import { InitialAvatar, SegmentedControl } from '../shared/ui';
import { useGoalTypeRequests } from '../../hooks/useCategories';
import GoalTypesTab from '../goalTypes/GoalTypesTab';
import { BackIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';

function errorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err) && typeof err.response?.data?.error === 'string') {
    return err.response.data.error;
  }
  return fallback;
}

/** The invite link with Copy / Share / New link. Admins only. */
function InviteSection({ code, desktop }: { code: string; desktop: boolean }) {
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
function RequestsSection({ desktop }: { desktop: boolean }) {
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

interface MemberRowProps {
  member: GroupMember;
  isMe: boolean;
  isAdminView: boolean;
  isLastAdmin: boolean;
  onRoleChange: (role: 'admin' | 'member') => void;
  busy: boolean;
}

function RoleButton({ member, isLastAdmin, onRoleChange, busy }: Omit<MemberRowProps, 'isMe' | 'isAdminView'>) {
  const isAdmin = member.role === 'admin';
  return (
    <Button
      size="small"
      variant="outlined"
      disabled={busy || (isAdmin && isLastAdmin)}
      onClick={() => onRoleChange(isAdmin ? 'member' : 'admin')}
      aria-label={`${isAdmin ? 'Remove admin from' : 'Make admin'} ${member.display_name}`}
      title={isAdmin && isLastAdmin ? 'A group needs at least one admin' : undefined}
    >
      {isAdmin ? 'Remove admin' : 'Make admin'}
    </Button>
  );
}

function MemberRow(props: MemberRowProps) {
  const { member, isMe, isAdminView } = props;
  return (
    <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.25, pl: 2, pr: 1.5 }}>
      <InitialAvatar name={member.display_name} color={member.avatar_color} size={36} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography noWrap sx={{ fontSize: 15, fontWeight: 600 }}>
          {member.display_name}
          {isMe && (
            <Box component="span" sx={{ color: COLORS.muted, fontWeight: 500 }}>
              {' '}
              (you)
            </Box>
          )}
        </Typography>
        {(member.role === 'admin' || !member.claimed) && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5, flexWrap: 'wrap' }}>
            {member.role === 'admin' && (
              <Box component="span" sx={{ height: 22, px: 1.25, borderRadius: '11px', bgcolor: COLORS.segBg, fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center' }}>
                Admin
              </Box>
            )}
            {!member.claimed && <Typography component="span" sx={{ fontSize: 12, color: COLORS.pace.close }}>Hasn&apos;t signed in yet</Typography>}
          </Box>
        )}
      </Box>
      {isAdminView && <RoleButton {...props} />}
    </Box>
  );
}

function MembersTable({ members, rowProps }: { members: GroupMember[]; rowProps: (m: GroupMember) => MemberRowProps }) {
  const cell = { py: 1.25, px: 0, fontSize: 14, textAlign: 'left' as const };
  return (
    <Box component="section" aria-label="Members" sx={{ ...CARD_SX, borderRadius: '22px', px: 2.5, py: 1, overflowX: 'auto' }}>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', minWidth: 480 }}>
        <Box component="caption" sx={{ ...SECTION_LABEL_SX, textAlign: 'left', my: 1.5 }}>
          Members · {members.length}
        </Box>
        <thead>
          <Box component="tr" sx={{ color: COLORS.muted, '& th': { ...cell, fontSize: 12, fontWeight: 600 } }}>
            <th>Name</th>
            <th>Role</th>
            <th>Sign-in</th>
            <Box component="th" sx={{ textAlign: 'right !important' }}>Actions</Box>
          </Box>
        </thead>
        <tbody>
          {members.map((m) => {
            const props = rowProps(m);
            return (
              <Box component="tr" key={m.id} sx={{ borderTop: `1px solid ${COLORS.divider}`, '& td': cell }}>
                <td>
                  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.25, fontWeight: 600 }}>
                    <InitialAvatar name={m.display_name} color={m.avatar_color} size={32} />
                    {m.display_name}
                    {props.isMe && <Box component="span" sx={{ color: COLORS.muted, fontWeight: 500 }}>(you)</Box>}
                  </Box>
                </td>
                <td>{m.role === 'admin' ? 'Admin' : 'Member'}</td>
                <Box component="td" sx={{ color: m.claimed ? COLORS.ink : COLORS.pace.close }}>
                  {m.claimed ? 'Signed in' : "Hasn't signed in yet"}
                </Box>
                <Box component="td" sx={{ textAlign: 'right !important' }}>
                  {props.isAdminView && <RoleButton {...props} />}
                </Box>
              </Box>
            );
          })}
        </tbody>
      </Box>
    </Box>
  );
}

/** /members - who is in the group; admins also get the invite link, join requests and roles. */
export default function MembersPage() {
  const { selectedUser } = useUserContext();
  const group = useCurrentGroup();
  const setRole = useSetMemberRole();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  const [error, setError] = useState<string | null>(null);

  const isAdmin = selectedUser?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const joinRequests = useJoinRequests(isAdmin);
  const typeRequests = useGoalTypeRequests(isAdmin);
  const waitingMembers = joinRequests.data?.requests.length ?? 0;
  const waitingTypes = (typeRequests.data?.types.length ?? 0) + (typeRequests.data?.units.length ?? 0);
  const tab: 'members' | 'types' = isAdmin && searchParams.get('tab') === 'types' ? 'types' : 'members';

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

  const rowProps = (m: GroupMember): MemberRowProps => ({
    member: m,
    isMe: m.id === selectedUser?.id,
    isAdminView: isAdmin,
    isLastAdmin: adminCount <= 1,
    busy: setRole.isPending,
    onRoleChange: (role) => void changeRole(m, role),
  });

  const roleError = error && (
    <Alert severity="error" role="alert">
      {error}
    </Alert>
  );

  const header = (
    <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      {!isDesktop && (
        <IconButton aria-label="Back to Today" onClick={() => navigate('/dashboard')} sx={{ width: 44, height: 44, ml: -1.25 }}>
          <BackIcon />
        </IconButton>
      )}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
        <Box component="span" sx={isDesktop ? { fontSize: 14, fontWeight: 600, color: COLORS.muted } : EYEBROW_SX}>
          {isAdmin ? 'Manage group' : 'Your group'} · {members.length} {members.length === 1 ? 'member' : 'members'}
        </Box>
        <Typography component="h1" variant="h4" sx={{ fontSize: isDesktop ? 34 : 26 }}>
          {name}
        </Typography>
      </Box>
    </Box>
  );

  // Admins switch between the people and the goal types waiting on them
  const tabs = isAdmin && (
    <SegmentedControl
      ariaLabel="Manage"
      fullWidth={!isDesktop}
      value={tab}
      onChange={(next) => setSearchParams(next === 'types' ? { tab: 'types' } : {}, { replace: true })}
      options={[
        { value: 'members', label: waitingMembers > 0 ? `Members · ${waitingMembers} waiting` : 'Members' },
        { value: 'types', label: waitingTypes > 0 ? `Goal types · ${waitingTypes} waiting` : 'Goal types' },
      ]}
    />
  );

  if (isDesktop) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2 }}>
          {header}
          {tabs}
        </Box>
        {tab === 'types' ? (
          <GoalTypesTab />
        ) : (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3, alignItems: 'flex-start' }}>
            <Box sx={{ flex: '3 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
              {isAdmin && <RequestsSection desktop />}
              <MembersTable members={members} rowProps={rowProps} />
              {roleError}
            </Box>
            {isAdmin && invite_code && (
              <Box sx={{ flex: '2 1 320px', minWidth: 0 }}>
                <InviteSection code={invite_code} desktop />
              </Box>
            )}
          </Box>
        )}
      </Box>
    );
  }

  if (tab === 'types') {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: 1 }}>
        {header}
        {tabs}
        <GoalTypesTab />
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: 1 }}>
      {header}
      {tabs}
      {isAdmin && <RequestsSection desktop={false} />}
      {isAdmin && invite_code && <InviteSection code={invite_code} desktop={false} />}
      <Box component="section" aria-label="Members" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
          Members · {members.length}
        </Typography>
        <Box component="ul" sx={{ ...CARD_SX, listStyle: 'none', m: 0, p: 0, '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
          {members.map((m) => (
            <MemberRow key={m.id} {...rowProps(m)} />
          ))}
        </Box>
        {roleError}
      </Box>
    </Box>
  );
}
