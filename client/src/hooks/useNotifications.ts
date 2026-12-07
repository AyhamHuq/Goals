import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getNotificationPreferences,
  sendTestNotification,
  updateNotificationPreferences,
  type NotificationPreferencesPatch,
} from '../api/notifications';
import { ME_QUERY_KEY } from './useMe';

export const NOTIFICATION_PREFS_KEY = ['notification-preferences'] as const;

/** My notification settings (effective channels, timing, quiet hours). */
export function useNotificationPreferences(enabled = true) {
  return useQuery({ queryKey: NOTIFICATION_PREFS_KEY, queryFn: getNotificationPreferences, enabled });
}

export function useUpdateNotificationPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: NotificationPreferencesPatch) => updateNotificationPreferences(patch),
    onSuccess: (prefs) => {
      queryClient.setQueryData(NOTIFICATION_PREFS_KEY, prefs);
      // push_reminders_enabled and reminder_hour also live on the signed-in profile and the admin's member list
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ['users'] }),
        queryClient.invalidateQueries({ queryKey: ['manage'] }),
      ]);
    },
  });
}

export function useSendTestNotification() {
  return useMutation({ mutationFn: sendTestNotification });
}
