import apiClient from './client';
import { User } from '../types';

export interface AuthConfig {
  google: boolean;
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
