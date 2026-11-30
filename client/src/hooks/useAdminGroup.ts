import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/** The admin dashboard's selected group lives in the URL (`?group=<id>`) so pages are linkable. */
export const ADMIN_GROUP_PARAM = 'group';
export const ADMIN_GROUP_STORAGE_KEY = 'admin.group';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isGroupId(value: string | null | undefined): value is string {
  return !!value && UUID_RE.test(value);
}

/** localStorage can throw (private windows, blocked site data), so every access is guarded. */
export function readStoredGroup(): string | undefined {
  try {
    const v = window.localStorage.getItem(ADMIN_GROUP_STORAGE_KEY);
    return isGroupId(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

export function writeStoredGroup(groupId: string | undefined): void {
  try {
    if (groupId) window.localStorage.setItem(ADMIN_GROUP_STORAGE_KEY, groupId);
    else window.localStorage.removeItem(ADMIN_GROUP_STORAGE_KEY);
  } catch {
    /* the choice just will not be remembered */
  }
}

/**
 * The selected group, or undefined for "All groups".
 * `setGroupId` updates the URL and remembers the choice; `withGroup(path)` appends the current
 * selection to an in-app link so it survives navigation.
 */
export function useAdminGroup() {
  const [params, setParams] = useSearchParams();
  const raw = params.get(ADMIN_GROUP_PARAM);
  const groupId = isGroupId(raw) ? raw : undefined;

  const setGroupId = useCallback(
    (id: string | undefined) => {
      writeStoredGroup(id);
      setParams(
        prev => {
          const next = new URLSearchParams(prev);
          if (id) next.set(ADMIN_GROUP_PARAM, id);
          else next.delete(ADMIN_GROUP_PARAM);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const withGroup = useCallback(
    (path: string, id: string | undefined = groupId) =>
      id ? `${path}${path.includes('?') ? '&' : '?'}${ADMIN_GROUP_PARAM}=${id}` : path,
    [groupId],
  );

  return { groupId, hasGroupParam: raw !== null, setGroupId, withGroup };
}
