import { createAuthClient } from 'better-auth/react';

// Same-origin: nginx (and the Vite dev proxy) forwards /api/auth to Express, so the
// session cookie is first-party and works inside the iOS home-screen PWA.
export const authClient = createAuthClient();
