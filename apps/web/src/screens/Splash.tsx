import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { hasCompletedRound } from '../lib/returning';

/**
 * Landing screen (F-SPL). Brand + Play button render immediately — content
 * sync itself is already running in the background via `<ContentSync/>`,
 * mounted once at the composition root, so Splash never blocks on it
 * (F-SPL-02 / F-SYNC-03).
 *
 * Returning players (`hasCompletedRound()` resolves `true`) are sent on to
 * `/categories` via a normal `navigate()` call — a PUSH, not a redirect/
 * replace — so the browser/history back button still returns here (F-SPL-03).
 */
export function Splash(): React.JSX.Element {
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;

    void hasCompletedRound().then((returning) => {
      if (!cancelled && returning) {
        navigate('/categories');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [navigate]);

  return (
    <main className="splash">
      <h1 className="splash__brand">Wordfall</h1>
      <button type="button" className="splash__play" onClick={() => navigate('/categories')}>
        Play
      </button>
    </main>
  );
}
