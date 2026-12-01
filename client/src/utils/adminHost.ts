/**
 * The admin panel now lives inside the main app (Manage group), so the old admin hostnames
 * (admin-goals.example.com, admin.example.com) only exist to be sent there. This returns the main
 * app's hostname for one of them, or null for any other host.
 */
export function mainHostFor(hostname: string): string | null {
  if (hostname.startsWith('admin-')) return hostname.slice('admin-'.length);
  if (hostname.startsWith('admin.')) return hostname.slice('admin.'.length);
  return null;
}

/** Where the old admin site's visitors should go: the main app's Manage group page. */
export function mainAppUrl(location: Pick<Location, 'protocol' | 'hostname' | 'port'>): string | null {
  const host = mainHostFor(location.hostname);
  if (!host) return null;
  return `${location.protocol}//${host}${location.port ? `:${location.port}` : ''}/members`;
}
