import { getCurrentMember } from '../auth/currentMember';
import type { User } from '../types';

/*
 * Route tests run as a signed-in member by mocking the single auth seam. In the test file:
 *
 *   jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
 *   beforeEach(() => { mockQuery.mockReset(); mockMember(); });
 *
 * then mockSignedOut() / mockNoProfile() for the 401 / 403 cases.
 */

export const ME_ID = '11111111-1111-4111-8111-111111111111';
export const MY_GROUP_ID = '22222222-2222-4222-8222-222222222222';
/** A profile in MY_GROUP_ID other than ME_ID. */
export const TEAMMATE_ID = '33333333-3333-4333-8333-333333333333';

const mocked = getCurrentMember as jest.Mock;

export interface MemberOverrides {
  id?: string;
  group_id?: string;
  role?: 'admin' | 'member';
}

/** Signs the next requests in as a member (defaults: ME_ID in MY_GROUP_ID, role 'member'). */
export function mockMember(overrides: MemberOverrides = {}): User {
  const id = overrides.id ?? ME_ID;
  const member = {
    id,
    group_id: overrides.group_id ?? MY_GROUP_ID,
    display_name: 'Me',
    avatar_color: '#1976d2',
    sort_order: 0,
    last_active_at: null,
    created_at: new Date('2026-01-01T00:00:00Z'),
    push_reminders_enabled: false,
    reminder_hour: 20,
    auth_user_id: `auth-${id}`,
    role: overrides.role ?? 'member',
  } satisfies User;
  mocked.mockResolvedValue({
    authUser: { id: member.auth_user_id, email: 'me@example.com', name: member.display_name },
    member,
  });
  return member;
}

/** No session at all: requireMember answers 401. */
export function mockSignedOut(): void {
  mocked.mockResolvedValue({ authUser: null, member: null });
}

/** Signed in, but no `users` profile yet: requireMember answers 403 { error: 'no_profile' }. */
export function mockNoProfile(): void {
  mocked.mockResolvedValue({
    authUser: { id: 'auth-new', email: 'new@example.com', name: 'New Person' },
    member: null,
  });
}
