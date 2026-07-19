import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Settings as SettingsValues } from '@wordfall/content-client';
// JSON import of apps/web's own package.json — resolveJsonModule is on
// (apps/web/tsconfig.json) and Vite handles JSON imports natively, same
// precedent as main.tsx's `@wordfall/content-client/seed/seed.json` import
// (M3-4 review fix — replaces a static version literal that could drift
// from the checked-in package.json).
import pkg from '../../package.json';
import { useServices } from '../app/services';
import { applyReduceMotionOverride } from '../lib/motion';
import styles from './Settings.module.css';

const PRIVACY_URL = 'https://wordfall.app/privacy';

/** The two settings toggles interactive on web — Haptics has no web equivalent (see the SwitchRow below, rendered disabled, never omitted). */
type ToggleKey = 'sound' | 'reduceMotionOverride';

// Mirrors `KeyValueSettingsStore`'s own `DEFAULTS` (packages/content-client/
// src/settings-store.ts, frozen — not importable, that module keeps it
// private) — the M3 global constraints pin these exact values (`settings:v1`
// key, sound `true`, haptics `true`, reduceMotionOverride `false`). Used
// ONLY as the mount-time fallback when `settings.get()` itself rejects (a
// corrupted/unavailable store, distinct from `KeyValueSettingsStore.get()`'s
// OWN internal fallback for unparseable JSON, which already resolves rather
// than rejecting) — so a broken read still lets the screen render usable
// switches instead of hanging on "Loading settings…" forever. Mirrors
// mobile's app/settings.tsx `FALLBACK_SETTINGS` (M3-1 review fix there;
// M3-4 review fix here).
const FALLBACK_SETTINGS: SettingsValues = { sound: true, haptics: true, reduceMotionOverride: false };

interface SwitchRowProps {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange?: (next: boolean) => void;
}

/**
 * A real `<button role="switch" aria-checked>` (WAI-ARIA switch pattern),
 * not a styled `<input type="checkbox">` — keyboard-operable (Enter/Space)
 * for free, with a visible `:focus-visible` outline via Settings.module.css.
 * `next` is computed here, from THIS render's own `checked` prop — always
 * fresh for this specific row at click time (mirrors how RN's `Switch`
 * hands `onValueChange` a boolean it already computed from its own current
 * `value`), which is what lets `Settings`' `persist()` queue below stay a
 * pure/side-effect-free `setValues` updater (see its doc comment).
 */
function SwitchRow({ label, description, checked, disabled = false, onChange }: SwitchRowProps): React.JSX.Element {
  return (
    <div className={styles.row} data-testid={`setting-row-${label.toLowerCase().replace(/\s+/g, '-')}`}>
      <div className={styles.rowText}>
        <span className={styles.rowLabel}>{label}</span>
        {description && <span className={styles.rowDescription}>{description}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        data-on={checked}
        className={styles.switch}
        onClick={() => onChange?.(!checked)}
      >
        <span className={styles.switchThumb} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Real settings screen (G6/M3-4), mirroring mobile's reviewed H6
 * (apps/mobile/app/settings.tsx) one-for-one in web idioms. Sound/reduce-motion
 * toggles persist through `SettingsStore` (frozen contract); Reset stats
 * confirms via an inline two-tap step (no `window.confirm`) before calling
 * `StatsStore.resetAll()` — scoped to stats only, matching mobile exactly
 * (an earlier brief draft also called for wiping recent-words; corrected
 * during implementation — see the task report). About shows a static
 * version/Privacy link/Licenses placeholder.
 *
 * **Platform divergence (deliberate — brief-specified):** Haptics has no web
 * equivalent. Rather than hiding the row (which would break settings parity
 * between platforms), it renders visible-but-disabled with an explanatory
 * note, exactly like every other row.
 *
 * **Concurrency (mirrors mobile H0's review finding, carried into H6):**
 * `KeyValueSettingsStore.set()` is a whole-object read-modify-write — two
 * overlapping `set()` calls (e.g. two switches toggled in quick succession)
 * can silently lose one of them, since the second call's read happens
 * before the first call's write lands. Every `set()` this screen issues
 * goes through `persist()` below, which chains them onto one shared
 * `queueRef` promise so they always run strictly one after another, never
 * overlapping (see test/settings.test.tsx's "concurrent toggle race" test).
 * Each switch is also disabled while its own write is in flight, as a
 * visible affordance (not load-bearing for correctness — the queue alone
 * already prevents the lost update).
 *
 * **Reduce-motion override propagation (G6/M3-4 design decision #2,
 * deliberately DIFFERENT from mobile H6):** web's animations are pure CSS,
 * driven by `--wf-motion-*` custom properties and the
 * `prefers-reduced-motion` kill block in styles/global.css (extended with a
 * twin `:root[data-reduce-motion="true"]` selector). `applyReduceMotionOverride()`
 * (src/lib/motion.ts) flips that DOM attribute SYNCHRONOUSLY, in the same
 * tick as the click — ahead of, and independent of, the async
 * `SettingsStore.set()` persist below. Mobile's H6 instead waits for
 * persist to resolve before calling `setReduceMotionOverride()`, because RN
 * has no DOM to update in the meantime; web has no such gap to wait out.
 *
 * **`.catch` fallback sweep (M3-4 review fix, mirroring mobile's own M3-1
 * review fix):** this screen branched off before mobile's H6 picked up its
 * M3-1 fix-pack, so it initially shipped without either `.catch`. Both are
 * now mirrored: a rejected mount-time `settings.get()` falls back to
 * `FALLBACK_SETTINGS` and exits "Loading settings…" instead of hanging
 * forever, and a rejected `persist()` write inside `handleToggle` rolls the
 * optimistic toggle back to its pre-toggle value instead of leaving the
 * switch showing a value that was never actually saved.
 */
export function Settings(): React.JSX.Element {
  const { settings, stats } = useServices();
  const [values, setValues] = useState<SettingsValues | null>(null);
  const [pending, setPending] = useState<ReadonlySet<ToggleKey>>(new Set());
  const [confirmingReset, setConfirmingReset] = useState(false);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;

    void settings
      .get()
      .then((loaded) => {
        if (!cancelled) {
          setValues(loaded);
        }
      })
      .catch(() => {
        // A rejected read (e.g. a broken/unavailable store) still exits
        // "Loading settings…" — fall back to the same defaults a fresh
        // install would see, rather than leaving the screen stuck forever.
        if (!cancelled) {
          setValues(FALLBACK_SETTINGS);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [settings]);

  const persist = useCallback(
    <K extends ToggleKey>(key: K, value: SettingsValues[K]): Promise<void> => {
      const run = queueRef.current.then(() => settings.set(key, value));
      // Keep the shared chain alive even if this particular write rejects,
      // so a later queued write never gets stuck behind a failed one.
      queueRef.current = run.catch(() => undefined);
      return run;
    },
    [settings]
  );

  const handleToggle = useCallback(
    (key: ToggleKey) => (next: boolean) => {
      // Functional update captures whatever the switch's value actually was
      // right before this toggle (never a possibly-stale `values` read off
      // this callback's own closure) so a failed persist below can roll
      // back to exactly that, not just blindly to `!next` — mirrors
      // mobile's app/settings.tsx `handleToggle` (M3-4 review fix).
      let previousValue: boolean | undefined;
      setValues((current) => {
        if (!current) {
          return current;
        }
        previousValue = current[key];
        return { ...current, [key]: next };
      });
      setPending((current) => new Set(current).add(key));

      if (key === 'reduceMotionOverride') {
        applyReduceMotionOverride(next);
      }

      void persist(key, next)
        .catch(() => {
          // The write never actually landed — roll back the optimistic
          // toggle so the switch stops claiming a value that was never
          // persisted, AND revert the `data-reduce-motion` DOM attribute
          // applied synchronously above (M3-4 re-review): without this,
          // a failed turn-OFF leaves the switch showing "on" while motion
          // actually runs at full speed — silently claiming an a11y
          // protection that isn't applied. Switch state and attribute must
          // never disagree.
          setValues((current) => (current && previousValue !== undefined ? { ...current, [key]: previousValue } : current));
          if (key === 'reduceMotionOverride' && previousValue !== undefined) {
            applyReduceMotionOverride(previousValue);
          }
        })
        .finally(() => {
          setPending((current) => {
            const nextPending = new Set(current);
            nextPending.delete(key);
            return nextPending;
          });
        });
    },
    [persist]
  );

  const handleResetStatsRequest = useCallback(() => setConfirmingReset(true), []);
  const handleResetStatsCancel = useCallback(() => setConfirmingReset(false), []);
  const handleResetStatsConfirm = useCallback(() => {
    setConfirmingReset(false);
    // Same .catch class as the M3-1 sweep (M3 final review MIN-1): a rejected
    // reset is a silent non-reset — swallow to avoid an unhandled rejection;
    // stats simply remain, visibly, un-reset.
    void stats.resetAll().catch(() => {});
  }, [stats]);

  return (
    <main className={styles.container}>
      <div className={styles.headerRow}>
        <Link to="/categories" className={styles.backLink} aria-label="Back to Categories">
          <span aria-hidden="true">{'‹'}</span>
        </Link>
        <h1 className={styles.heading}>Settings</h1>
      </div>

      {values === null ? (
        <p className={styles.loading}>Loading settings…</p>
      ) : (
        <>
          <h2 className={styles.sectionTitle}>Sound &amp; feel</h2>
          <SwitchRow label="Sound" checked={values.sound} disabled={pending.has('sound')} onChange={handleToggle('sound')} />
          <SwitchRow
            label="Haptics"
            description="Haptics aren't available on web yet."
            checked={values.haptics}
            disabled
          />
          <SwitchRow
            label="Reduce motion"
            description="Turns off animations, even if your device's own reduce-motion setting is off."
            checked={values.reduceMotionOverride}
            disabled={pending.has('reduceMotionOverride')}
            onChange={handleToggle('reduceMotionOverride')}
          />

          <h2 className={styles.sectionTitle}>Stats</h2>
          {confirmingReset ? (
            <div className={styles.confirmRow} role="group" aria-label="Confirm reset stats">
              <p className={styles.confirmText}>
                Reset stats? This clears every category&apos;s win/loss record and streaks. This can&apos;t be undone.
              </p>
              <div className={styles.confirmActions}>
                <button type="button" className={styles.cancelButton} onClick={handleResetStatsCancel}>
                  Cancel
                </button>
                <button type="button" className={styles.destructiveButton} onClick={handleResetStatsConfirm}>
                  Reset
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className={styles.actionRow} onClick={handleResetStatsRequest}>
              Reset stats
            </button>
          )}

          <h2 className={styles.sectionTitle}>About</h2>
          <p className={styles.aboutRow}>{`Version ${pkg.version}`}</p>
          <a className={styles.aboutLink} href={PRIVACY_URL} target="_blank" rel="noreferrer noopener">
            Privacy policy
          </a>
          <div className={styles.aboutRow}>
            <span className={styles.rowLabel}>Licenses</span>
            <span className={styles.rowDescription}>Open-source license list ships in a later release (K2).</span>
          </div>
        </>
      )}
    </main>
  );
}
