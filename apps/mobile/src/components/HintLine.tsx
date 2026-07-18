import { StyleSheet, Text } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

export interface HintLineProps {
  hint: string;
}

/**
 * The current word's hint text (`UseGameRoundResult.hint`). Mirrors
 * apps/web's HintLine's text format exactly (`Hint: <hint>`, empty string
 * when there's no hint yet). Web's `aria-live="polite"` carries its own §4
 * "guesses/results announced" requirement piece; H3a is explicitly
 * out-of-scope for announcements (H3b's domain, via
 * `AccessibilityInfo.announceForAccessibility`), so this stays a plain
 * `Text` for now.
 */
export function HintLine({ hint }: HintLineProps): React.JSX.Element {
  return <Text style={styles.hint}>{hint ? `Hint: ${hint}` : ''}</Text>;
}

const styles = StyleSheet.create({
  hint: {
    textAlign: 'center',
    color: tokens.color.ink,
    opacity: 0.85,
  },
});
