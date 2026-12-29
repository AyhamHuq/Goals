import React from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Box, IconButton, Typography } from '@mui/material';
import { useUserContext } from '../../context/UserContext';
import { useCurrentGroup } from '../../hooks/useGroups';
import { useManageCounts } from '../../hooks/useManage';
import { COLORS, EYEBROW_SX } from '../../theme/tokens';
import { BackIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';
import ChallengesSection from './challenges/ChallengesSection';
import ExportSection from './export/ExportSection';
import InsightsSection from './insights/InsightsSection';
import ManageHub from './ManageHub';
import ManageTabs from './ManageTabs';
import MembersReadOnly from './MembersReadOnly';
import PeopleSection from './people/PeopleSection';
import RemindersSection from './reminders/RemindersSection';
import SeasonsSection from './seasons/SeasonsSection';
import { isSectionKey, sectionDef, sectionPath, type SectionKey } from './sections';
import TypesSection from './types/TypesSection';

const SECTION_COMPONENTS: Record<SectionKey, React.ComponentType> = {
  insights: InsightsSection,
  people: PeopleSection,
  types: TypesSection,
  seasons: SeasonsSection,
  challenges: ChallengesSection,
  reminders: RemindersSection,
  export: ExportSection,
};

/**
 * /members and /members/:section. Admins get the admin panel: tabs on desktop, a hub with one page
 * per section on phones. Everyone else sees the plain member list.
 */
export default function ManagePage() {
  const { section } = useParams();
  const [searchParams] = useSearchParams();
  const { selectedUser } = useUserContext();
  const isDesktop = useIsDesktop();
  const navigate = useNavigate();
  const group = useCurrentGroup();
  const isAdmin = selectedUser?.role === 'admin';
  const counts = useManageCounts(isAdmin);

  if (!isAdmin) return section ? <Navigate to="/members" replace /> : <MembersReadOnly />;

  // The old "/members?tab=types" link
  if (!section && searchParams.get('tab') === 'types') return <Navigate to={sectionPath('types')} replace />;
  if (!section) return isDesktop ? <Navigate to={sectionPath('insights')} replace /> : <ManageHub />;
  if (!isSectionKey(section)) return <Navigate to="/members" replace />;

  const Section = SECTION_COMPONENTS[section];
  const def = sectionDef(section);
  const groupName = group.data?.name ?? '';

  if (isDesktop) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box component="header" sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <Box component="span" sx={{ fontSize: 14, fontWeight: 600, color: COLORS.muted }}>Manage group</Box>
            <Typography component="h1" variant="h4" sx={{ fontSize: 34 }}>{groupName}</Typography>
          </Box>
          <ManageTabs counts={counts} />
        </Box>
        <Section />
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25, pt: 1 }}>
      <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <IconButton aria-label="Back to Manage group" onClick={() => navigate('/members')} sx={{ width: 44, height: 44, ml: -1.25 }}>
          <BackIcon />
        </IconButton>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <Box component="span" sx={EYEBROW_SX}>Manage group</Box>
          <Typography component="h1" variant="h4" sx={{ fontSize: 26 }}>{def.label}</Typography>
        </Box>
      </Box>
      <Section />
    </Box>
  );
}
