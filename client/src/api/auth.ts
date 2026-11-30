import apiClient from './client';
import { User } from '../types';

export interface DemoAccount {
  display_name: string;
  email: string;
  avatar_color: string;
}

export interface AuthConfig {
  google: boolean;
  /** The server can email password reset links (Resend is configured). */
  passwordReset?: boolean;
  /** One-tap demo sign-in is on (demo, sandbox, local dev). */
  quickLogin?: boolean;
  demoAccounts?: DemoAccount[];
  /** Shared password of the demo accounts; only sent when quickLogin is on. */
  demoPassword?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface MeResponse {
  authUser: AuthUser | null;
  member: User | null;
}

export async function getAuthConfig(): Promise<AuthConfig> {
  const res = await apiClient.get<AuthConfig>('/auth-config');
  return res.data;
}

export async function getMe(): Promise<MeResponse> {
  const res = await apiClient.get<MeResponse>('/me');
  return res.data;
}

/** Attaches the signed-in login to the profile a claim link was issued for. */
export async function claimProfile(token: string): Promise<User> {
  const res = await apiClient.post<{ member: User }>(`/claims/${encodeURIComponent(token)}`);
  return res.data.member;
}
