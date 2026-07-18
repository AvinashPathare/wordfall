import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tokens } from '@wordfall/design-tokens';

export interface SettingRowProps {
  /** Row's primary label (also used as the `accessibilityLabel` when the row itself is pressable). */
  label: string;
  /** Optional secondary line under the label — a static value (app version) or short helper copy. */
  description?: string;
  /** Trailing control, e.g. a `Switch`. Omit for a pressable action row (no trailing control) or a static row. */
  children?: ReactNode;
  /**
   * Makes the whole row pressable (H global constraint: ≥44pt target,
   * `accessibilityRole="button"`) — used for "Reset stats" and "Privacy
   * policy". Omit for a switch row (the `Switch` child owns its own
   * `accessibilityRole="switch"` interaction) or a static informational row
   * (e.g. "Version", "Licenses").
   */
  onPress?: () => void;
  /** Disables a pressable row (e.g. while its action is in flight) — no-op for non-pressable rows. */
  disabled?: boolean;
  testID?: string;
}

/**
 * One settings list row: label (+ optional description) on the left, an
 * optional trailing control on the right. Every row is at least 44pt tall
 * (H global constraint: "≥44 pt targets"), whether it's a plain
 * informational row, hosts a `Switch`, or is itself pressable.
 */
export function SettingRow({ label, description, children, onPress, disabled, testID }: SettingRowProps): React.JSX.Element {
  const content = (
    <View style={styles.row}>
      <View style={styles.textColumn}>
        <Text style={styles.label}>{label}</Text>
        {description ? <Text style={styles.description}>{description}</Text> : null}
      </View>
      {children ? <View style={styles.control}>{children}</View> : null}
    </View>
  );

  if (!onPress) {
    return (
      <View style={styles.container} testID={testID}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.container, pressed && styles.pressed, disabled && styles.disabled]}
      testID={testID}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    gap: 12,
  },
  textColumn: { flex: 1 },
  label: { fontSize: 16, fontWeight: '600', color: tokens.color.ink },
  description: { fontSize: 13, color: tokens.color.ink, opacity: 0.7, marginTop: 2 },
  control: { alignItems: 'flex-end' },
});
