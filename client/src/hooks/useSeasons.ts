import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createSeason, deleteSeason, getSeasons, updateSeason, type SeasonInput } from '../api/seasons';

/** The group's seasons, soonest first, past ones included. */
export function useSeasons() {
  return useQuery({ queryKey: ['seasons'], queryFn: getSeasons });
}

/** A season changes the goals on it, and so every screen that shows them. */
function useRefreshSeasons() {
  const qc = useQueryClient();
  return () =>
    Promise.all(['seasons', 'dashboard', 'goals'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

export function useCreateSeason() {
  const refresh = useRefreshSeasons();
  return useMutation({ mutationFn: (season: SeasonInput) => createSeason(season), onSuccess: refresh });
}

export function useUpdateSeason() {
  const refresh = useRefreshSeasons();
  return useMutation({
    mutationFn: ({ id, season }: { id: string; season: SeasonInput }) => updateSeason(id, season),
    onSuccess: refresh,
  });
}

export function useDeleteSeason() {
  const refresh = useRefreshSeasons();
  return useMutation({ mutationFn: (id: string) => deleteSeason(id), onSuccess: refresh });
}
