import { describe, expect, it } from 'vitest';
import { buildProviders } from '../src/server/auth';

/**
 * `buildProviders(env)` is a pure function of an env-shaped object (never
 * reads `process.env` itself) precisely so this gating is unit-testable
 * without booting Auth.js or mutating global state. Providers are
 * distinguished by `.type` (`'oidc'` for Google, `'credentials'` for the dev
 * login) rather than by a custom `.id` — see auth.ts's docstring: the raw
 * provider-factory return value only exposes overridden ids/names once
 * merged inside `NextAuth()` itself, not on the object `buildProviders`
 * returns directly, so `.type` is the stable, factory-default signal to
 * assert on here.
 */
describe('buildProviders', () => {
  it('production env excludes the dev credentials provider from the provider list', () => {
    const providers = buildProviders({
      NODE_ENV: 'production',
      AUTH_DEV_LOGIN: '1',
      AUTH_GOOGLE_ID: 'google-client-id',
      AUTH_GOOGLE_SECRET: 'google-client-secret',
    });

    expect(providers.some((p) => p.type === 'credentials')).toBe(false);
    expect(providers.some((p) => p.type === 'oidc')).toBe(true);
  });

  it('dev provider present only when AUTH_DEV_LOGIN=1 and NODE_ENV is not production', () => {
    expect(
      buildProviders({ NODE_ENV: 'development', AUTH_DEV_LOGIN: '1' }).some((p) => p.type === 'credentials'),
    ).toBe(true);

    expect(
      buildProviders({ NODE_ENV: 'test', AUTH_DEV_LOGIN: '1' }).some((p) => p.type === 'credentials'),
    ).toBe(true);

    expect(
      buildProviders({ NODE_ENV: 'development', AUTH_DEV_LOGIN: '0' }).some((p) => p.type === 'credentials'),
    ).toBe(false);

    expect(buildProviders({ NODE_ENV: 'development' }).some((p) => p.type === 'credentials')).toBe(false);

    expect(
      buildProviders({ NODE_ENV: 'production', AUTH_DEV_LOGIN: '1' }).some((p) => p.type === 'credentials'),
    ).toBe(false);
  });

  it('google provider present only when both AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET are set', () => {
    expect(buildProviders({}).some((p) => p.type === 'oidc')).toBe(false);
    expect(buildProviders({ AUTH_GOOGLE_ID: 'id-only' }).some((p) => p.type === 'oidc')).toBe(false);
    expect(buildProviders({ AUTH_GOOGLE_SECRET: 'secret-only' }).some((p) => p.type === 'oidc')).toBe(false);
    expect(
      buildProviders({ AUTH_GOOGLE_ID: 'id', AUTH_GOOGLE_SECRET: 'secret' }).some((p) => p.type === 'oidc'),
    ).toBe(true);
  });

  it('returns an empty provider list when nothing is configured', () => {
    expect(buildProviders({ NODE_ENV: 'production' })).toHaveLength(0);
  });
});
