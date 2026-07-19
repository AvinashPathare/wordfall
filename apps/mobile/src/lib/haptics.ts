import { useRef } from 'react';
import type { SettingsStore } from '@wordfall/content-client';

export type HapticKind = 'wrong' | 'win' | 'lose';

export interface HapticsController {
  tick(kind: HapticKind): void;
}

/** The one slice of `expo-haptics` this module actually uses — kept narrow so the lazy `require()` below can be typed without importing `expo-haptics`'s own types at module scope. */
interface ExpoHapticsModule {
  impactAsync(style?: unknown): Promise<void>;
  notificationAsync(type?: unknown): Promise<void>;
  ImpactFeedbackStyle: { Medium: unknown };
  NotificationFeedbackType: { Success: unknown; Error: unknown };
}

/**
 * Hook wrapping `expo-haptics` (H8, alongside `src/lib/sound.ts`'s
 * `SoundManager`) behind the same settings-gated, lazy-load, swallow-errors
 * discipline — `wrong` guesses get a medium impact tick, round-end
 * win/lose get a notification-style success/error tick (RN's closest
 * equivalent to a distinct "something concluded" haptic, versus the
 * per-guess `impactAsync` "something collided" one).
 *
 * `settings` is captured in a ref refreshed on every render (the same
 * "latest ref" pattern `packages/game-hooks/src/use-game-round.ts` uses for
 * its own `stats`/`analytics`/`rand` — see that file's comment) rather than
 * closed over directly, so a caller that ever passed a fresh `settings`
 * reference across renders wouldn't leave `tick()` stuck reading a stale
 * one — though in practice `settings` is one stable service singleton from
 * `useServices()` for the whole app session. Inside `tick()` itself,
 * `settings.get()` is still read fresh on every single call (never cached
 * into a local snapshot) — same staleness discipline as `SoundManager.play()`.
 *
 * The returned `{ tick }` object is created once (lazily, via `useRef`) and
 * reused for the lifetime of the calling component — callers that pass it
 * into a `useCallback`/`useEffect` dependency array get a referentially
 * stable value, never a new object every render.
 *
 * `expo-haptics` itself is lazily `require()`d (the same pattern
 * `src/lib/sound.ts` uses for `expo-audio`) only once a `tick()` call has
 * already confirmed `haptics` is enabled, and cached for reuse — never at
 * module load, never for a player who has haptics off all session.
 */
export function useHaptics(settings: SettingsStore): HapticsController {
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const moduleRef = useRef<ExpoHapticsModule | null>(null);
  const controllerRef = useRef<HapticsController | null>(null);

  if (!controllerRef.current) {
    controllerRef.current = {
      tick(kind: HapticKind): void {
        void (async () => {
          try {
            const current = await settingsRef.current.get();
            if (!current.haptics) {
              return;
            }
            if (!moduleRef.current) {
              moduleRef.current = require('expo-haptics') as ExpoHapticsModule;
            }
            const haptics = moduleRef.current;
            switch (kind) {
              case 'wrong':
                await haptics.impactAsync(haptics.ImpactFeedbackStyle.Medium);
                break;
              case 'win':
                await haptics.notificationAsync(haptics.NotificationFeedbackType.Success);
                break;
              case 'lose':
                await haptics.notificationAsync(haptics.NotificationFeedbackType.Error);
                break;
            }
          } catch {
            // Swallowed — a failed haptic must never affect gameplay.
          }
        })();
      },
    };
  }

  return controllerRef.current;
}
