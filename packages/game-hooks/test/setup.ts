import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// vitest's shared preset does not enable `test.globals`, so
// @testing-library/react's built-in auto-cleanup (which detects an ambient
// `afterEach`) never registers on its own — wire it up explicitly. Without
// this, hooks left mounted between tests (e.g. useContentSync's
// `visibilitychange` listener) would leak across test cases in the same file.
afterEach(() => {
  cleanup();
});
