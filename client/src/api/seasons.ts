import apiClient from './client';
import type { Season, SeasonSummary } from '../types';

export async function getSeasons(): Promise<SeasonSummary[]> {
  const res = await apiClient.get<{ seasons: SeasonSummary[] }>('/seasons');
  return res.data.seasons;
}

export type SeasonInput = Pick<Season, 'name' | 'start_date' | 'end_date'>;

export async function createSeason(season: SeasonInput): Promise<SeasonSummary> {
  const res = await apiClient.post<SeasonSummary>('/manage/seasons', season);
  return res.data;
}

export async function updateSeason(id: string, season: SeasonInput): Promise<{ season: SeasonSummary; moved: number }> {
  const res = await apiClient.put<{ season: SeasonSummary; moved: number }>(`/manage/seasons/${id}`, season);
  return res.data;
}

export async function deleteSeason(id: string): Promise<void> {
  await apiClient.delete(`/manage/seasons/${id}`);
}
