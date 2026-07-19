import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

// vitest's shared preset does not enable `test.globals`, so
// @testing-library/react's built-in auto-cleanup (which detects an ambient
// `afterEach`) never registers on its own — wire it up explicitly, mirroring
// apps/web/test/setup.ts (this package's test suite moved verbatim from
// there in M3-7a, including its use of jest-dom matchers like
// `toBeInTheDocument()`).
afterEach(() => {
  cleanup();
});
