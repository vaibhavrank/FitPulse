import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';

import { colors } from '../theme';

interface ButtonProps {
  title: string;
  /** Read out instead of the title, when that is only a symbol. */
  label?: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  busy?: boolean;
  disabled?: boolean;
}

export function Button({ title, label, onPress, kind = 'primary', busy, disabled }: ButtonProps) {
  const color = kind === 'danger' ? colors.danger : colors.primary;
  const filled = kind === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { borderColor: color, backgroundColor: filled ? color : colors.card },
        (pressed || disabled) && styles.dimmed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={filled ? '#fff' : color} />
      ) : (
        <Text style={[styles.buttonText, { color: filled ? '#fff' : color }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} style={styles.input} {...input} />
    </View>
  );
}

interface ChoicesProps<T extends string> {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
}

export function Choices<T extends string>({ options, value, onChange }: ChoicesProps<T>) {
  return (
    <View style={styles.choices}>
      {options.map((option) => (
        <Choice
          key={option.value}
          label={option.label}
          selected={option.value === value}
          onPress={() => onChange(option.value)}
        />
      ))}
    </View>
  );
}

interface ChoiceProps {
  label: string;
  /** Read out instead of the label. */
  description?: string;
  selected: boolean;
  onPress: () => void;
}

export const Choice = ({ label, description, selected, onPress }: ChoiceProps) => (
  <Pressable
    accessibilityRole="radio"
    accessibilityLabel={description}
    accessibilityState={{ checked: selected }}
    onPress={onPress}
    style={[styles.choice, selected && styles.choiceSelected]}
  >
    <Text style={selected ? styles.choiceTextSelected : styles.text}>{label}</Text>
  </Pressable>
);

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

export const Card = ({ children }: { children: ReactNode }) => (
  <View style={styles.card}>{children}</View>
);

export const ErrorText = ({ children }: { children: string | null }) =>
  children ? (
    <Text accessibilityRole="alert" style={styles.error}>
      {children}
    </Text>
  ) : null;

export const styles = StyleSheet.create({
  // The raised Record button covers a little of the space above the tabs.
  screen: { padding: 16, paddingBottom: 36, gap: 16 },
  title: { fontSize: 24, fontWeight: '700', color: colors.text },
  heading: { fontSize: 17, fontWeight: '600', color: colors.text },
  text: { fontSize: 15, color: colors.text },
  muted: { fontSize: 14, color: colors.muted },
  error: { fontSize: 14, color: colors.danger },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  grow: { flex: 1 },
  card: {
    padding: 16,
    gap: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  button: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  dimmed: { opacity: 0.5 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500', color: colors.text },
  input: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    fontSize: 16,
    color: colors.text,
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    minHeight: 44,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  choiceSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  choiceTextSelected: { fontSize: 15, fontWeight: '600', color: '#fff' },
  stat: { flex: 1, gap: 2 },
  statValue: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
});
