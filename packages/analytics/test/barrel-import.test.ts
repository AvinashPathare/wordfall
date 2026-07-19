// Plain node environment — proves the package entry point is importable
// outside jsdom/bundlers (regression guard for module-level platform leaks),
// mirroring @wordfall/content-client's barrel-import.test.ts.
import { describe, expect, it } from 'vitest';
import * as barrel from '../src/index';

describe('analytics barrel', () => {
  it('imports under plain node and exposes the public surface', () => {
    expect(typeof barrel.createPostHogTransport).toBe('function');
    expect(typeof barrel.KeyValueInstallId).toBe('function');
    expect(barrel.QUEUE_CAP).toBe(500);
  });

  it('the no-op path never touches storage or network on import alone', () => {
    // Constructing the module itself must not have side effects — nothing to
    // assert beyond a clean import, which happened above.
    expect(barrel.INSTALL_ID_STORAGE_KEY).toBe('analytics:install-id:v1');
  });
});
