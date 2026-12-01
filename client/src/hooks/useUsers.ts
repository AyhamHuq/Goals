import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getUsers, updatePreferences, UserPreferences } from '../api/users';
import { ME_QUERY_KEY } from './useMe';

export function useUsers() {
  return useQuery({
    queryKey: ['users'],
    queryFn: getUsers,
  });
}

export function useUpdatePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, prefs }: { id: string; prefs: UserPreferences }) =>
      updatePreferences(id, prefs),
    // The signed-in profile comes from /api/me, so refresh it too
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['users'] }),
        queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ['manage'] }),
      ]),
  });
}
