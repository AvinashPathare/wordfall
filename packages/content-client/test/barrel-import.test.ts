// Plain node environment — proves the package entry point is importable
// outside jsdom/bundlers (regression guard for module-level platform leaks).
import * as barrel from '../src/index';
import { describe, expect, it } from 'vitest';

describe('content-client barrel', () => {
  it('imports under plain node and exposes the public surface', () => {
    expect(typeof barrel.parseSnapshot).toBe('function');
    expect(typeof barrel.ApiContentRepository).toBe('function');
    expect(typeof barrel.MemorySnapshotStore).toBe('function');
  });
});
