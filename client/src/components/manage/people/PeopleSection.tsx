import React, { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import { useUserContext } from '../../../context/UserContext';
import { useToast } from '../../Toast';
import { useCurrentGroup, useSetMemberRole } from '../../../hooks/useGroups';
import { useCreateClaimLink, useManageMembers } from '../../../hooks/useManage';
import type { ManageMember } from '../../../api/manage';
import { CARD_SX, COLORS, SECTION_LABEL_SX } from '../../../theme/tokens';
import { InitialAvatar } from '../../shared/ui';
import { useIsDesktop } from '../../shell/shell';
import { errorMessage } from '../errorMessage';
import { signInLabel } from '../format';
import InviteSection from './InviteSection';
import RequestsSection from './RequestsSection';

interface Actions {
  isLastAdmin: boolean;
  busy: boolean;
  onRoleChange: (member: ManageMember, role: 'admin' | 'member') => void;
  onClaimLink: (member: ManageMember) => void;
}

function MemberActions({ member, actions }: { member: ManageMember; actions: Actions }) {
  const isAdmin = member.role === 'admin';
  return (
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {!member.claimed && (
        <Button
          size="small"
          variant="outlined"
          disabled={actions.busy}
          onClick={() => actions.onClaimLink(member)}
          aria-label={`Send claim link to ${member.display_name}`}
        >
          Send claim link
        </Button>
      )}
      <Button
        size="small"
        variant="outlined"
        disabled={actions.busy || (isAdmin && actions.isLastAdmin)}
        onClick={() => actions.onRoleChange(member, isAdmin ? 'member' : 'admin')}
        aria-label={`${isAdmin ? 'Remove admin from' : 'Make admin'} ${member.display_name}`}
        title={isAdmin && actions.isLastAdmin ? 'A group needs at least one admin' : undefined}
      >
        {isAdmin ? 'Remove admin' : 'Make admin'}
      </Button>
    </Box>
  );
}

function MemberRow({ member, isMe, actions }: { member: ManageMember; isMe: boolean; actions: Actions }) {
  return (
    <Box component="li" sx={{ display: 'flex', flexDirection: 'column', gap: 1, py: 1.25, px: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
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
          <Typography sx={{ fontSize: 12, color: member.claimed ? COLORS.muted : COLORS.pace.close }}>
            {signInLabel(member)}
          </Typography>
        </Box>
        {member.role === 'admin' && (
          <Box component="span" sx={{ height: 24, px: 1.25, borderRadius: '12px', bgcolor: COLORS.segBg, fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center' }}>
            Admin
          </Box>
        )}
      </Box>
      <MemberActions member={member} actions={actions} />
    </Box>
  );
}

function MembersTable({ members, meId, actions }: { members: ManageMember[]; meId?: string; actions: Actions }) {
  const cell = { py: 1.25, px: 0, fontSize: 14, textAlign: 'left' as const };
  return (
    <Box component="section" aria-label="Members" sx={{ ...CARD_SX, borderRadius: '22px', px: 2.5, py: 1, overflowX: 'auto' }}>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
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
          {members.map((m) => (
            <Box component="tr" key={m.id} sx={{ borderTop: `1px solid ${COLORS.divider}`, '& td': cell }}>
              <td>
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.25, fontWeight: 600 }}>
                  <InitialAvatar name={m.display_name} color={m.avatar_color} size={32} />
                  {m.display_name}
                  {m.id === meId && <Box component="span" sx={{ color: COLORS.muted, fontWeight: 500 }}>(you)</Box>}
                </Box>
              </td>
              <td>{m.role === 'admin' ? 'Admin' : 'Member'}</td>
              <Box component="td" sx={{ color: m.claimed ? COLORS.ink : COLORS.pace.close }}>
                {signInLabel(m)}
              </Box>
              <Box component="td" sx={{ textAlign: 'right !important' }}>
                <MemberActions member={m} actions={actions} />
              </Box>
            </Box>
          ))}
        </tbody>
      </Box>
    </Box>
  );
}

/** Manage group → Members: join requests, the member list with roles and claim links, the invite link. */
export default function PeopleSection() {
  const isDesktop = useIsDesktop();
  const { selectedUser } = useUserContext();
  const { showToast } = useToast();
  const group = useCurrentGroup();
  const manage = useManageMembers();
  const setRole = useSetMemberRole();
  const claim = useCreateClaimLink();
  const [error, setError] = useState<string | null>(null);

  if (group.isLoading || manage.isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress />
      </Box>
    );
  }
  if (group.isError || manage.isError || !group.data || !manage.data) {
    return <Alert severity="error">Could not load your group. Please try again.</Alert>;
  }

  const members = manage.data.members;
  const inviteCode = group.data.invite_code;
  const adminCount = members.filter((m) => m.role === 'admin').length;

  const actions: Actions = {
    isLastAdmin: adminCount <= 1,
    busy: setRole.isPending || claim.isPending,
    onRoleChange: async (member, role) => {
      setError(null);
      try {
        await setRole.mutateAsync({ memberId: member.id, role });
      } catch (err) {
        setError(errorMessage(err, 'Could not change that role.'));
      }
    },
    onClaimLink: async (member) => {
      setError(null);
      try {
        const { url } = await claim.mutateAsync(member.id);
        try {
          await navigator.clipboard.writeText(url);
          showToast({ message: `Claim link for ${member.display_name} copied` });
        } catch {
          window.prompt(`Claim link for ${member.display_name}`, url);
        }
      } catch (err) {
        setError(errorMessage(err, 'Could not create a claim link.'));
      }
    },
  };

  const failure = error && (
    <Alert severity="error" role="alert">
      {error}
    </Alert>
  );

  if (isDesktop) {
    return (
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3, alignItems: 'flex-start' }}>
        <Box sx={{ flex: '3 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
          <RequestsSection desktop />
          <MembersTable members={members} meId={selectedUser?.id} actions={actions} />
          {failure}
        </Box>
        {inviteCode && (
          <Box sx={{ flex: '2 1 320px', minWidth: 0 }}>
            <InviteSection code={inviteCode} desktop />
          </Box>
        )}
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      <RequestsSection desktop={false} />
      {inviteCode && <InviteSection code={inviteCode} desktop={false} />}
      <Box component="section" aria-label="Members" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
          Members · {members.length}
        </Typography>
        <Box component="ul" sx={{ ...CARD_SX, listStyle: 'none', m: 0, p: 0, '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
          {members.map((m) => (
            <MemberRow key={m.id} member={m} isMe={m.id === selectedUser?.id} actions={actions} />
          ))}
        </Box>
        {failure}
      </Box>
    </Box>
  );
}
