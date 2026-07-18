import { useContentSync } from '@wordfall/game-hooks';
import { useServices } from './services';

/**
 * Mounted once at the composition root (see `main.tsx`), never per-screen:
 * `useContentSync` starts its launch sync as soon as this mounts, which is
 * during Splash (F-SPL-02) since Splash is the first route rendered — sync
 * runs in the background and never blocks or interrupts play (F-SYNC-03).
 * Renders nothing.
 */
export function ContentSync(): null {
  const { repo, analytics } = useServices();
  useContentSync(repo, analytics);
  return null;
}
