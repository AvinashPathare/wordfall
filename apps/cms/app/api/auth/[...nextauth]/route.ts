import { handlers } from '../../../../src/server/auth';

/**
 * Auth.js v5's App Router entrypoint: `handlers` already implements the
 * full `/api/auth/*` surface (sign-in, callback, sign-out, session, etc.)
 * for both providers wired in `src/server/auth.ts` — nothing route-specific
 * belongs in this file.
 */
export const { GET, POST } = handlers;
