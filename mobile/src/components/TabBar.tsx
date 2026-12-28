import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme';
import { Icon, type IconName } from './Icon';

const TABS = {
  Map: 'map',
  Squad: 'squad',
  Record: 'record',
  History: 'history',
  You: 'you',
} as const satisfies Record<string, IconName>;

export type Tab = keyof typeof TABS;

/** Tabs along the bottom, with recording as the raised button in the middle. */
export function TabBar({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {(Object.keys(TABS) as Tab[]).map((name) => {
        const selected = tab === name;
        const color = selected ? colors.primary : colors.muted;
        return (
          <Pressable
            key={name}
            accessibilityRole="tab"
            accessibilityLabel={name}
            accessibilityState={{ selected }}
            onPress={() => onChange(name)}
            style={styles.tab}
          >
            {name === 'Record' ? (
              <View style={styles.record}>
                <Icon name="record" size={28} color="#fff" />
              </View>
            ) : (
              <Icon name={TABS[name]} color={color} />
            )}
            <Text style={[styles.label, { color }, selected && styles.selected]}>{name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  tab: { flex: 1, height: 64, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 8, gap: 3 },
  label: { fontSize: 12, fontWeight: '500' },
  selected: { fontWeight: '700' },
  record: {
    width: 60,
    height: 60,
    marginTop: -28,
    borderRadius: 30,
    borderWidth: 4,
    borderColor: colors.card,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
