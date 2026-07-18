import { createHash, timingSafeEqual } from 'node:crypto';
import type { Session } from './session';

/**
 * D4: shared token-auth + system-session identity for the two canary API
 * routes (apps/cms/app/api/canary/publish, .../rollback). Extracted so the
 * SHA-256+`timingSafeEqual` comparison and the `canary@system` session shape
 * live in exactly one place instead of being duplicated per route (reviewer
 * Minor, folded in alongside the conditional-rollback fix since both route
 * files were already changing).
 */

export const CANARY_AUTHOR = 'canary@system';

export const CANARY_SESSION: Session = {
  userId: 'canary',
  email: CANARY_AUTHOR,
  role: 'publisher',
  sso: true,
};

/**
 * SHA-256 both sides before `timingSafeEqual` so a length mismatch — which
 * `timingSafeEqual` itself throws on for raw buffers of different length —
 * can never happen (both digests are always 32 bytes) and never leaks
 * anything about the provided token's length via which branch is taken.
 */
export function constantTimeEquals(a: string, b: string): boolean {
  const bufA = createHash('sha256').update(a).digest();
  const bufB = createHash('sha256').update(b).digest();
  return timingSafeEqual(bufA, bufB);
}

/** `Authorization: Bearer <token>` check, constant-time and length-mismatch-safe. */
export function isAuthorized(request: Request, token: string): boolean {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer (.+)$/.exec(header);
  if (match === null) return false;
  const provided = match[1];
  if (provided === undefined) return false;
  return constantTimeEquals(provided, token);
}
