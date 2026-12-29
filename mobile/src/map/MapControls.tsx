import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '../components/Icon';
import { colors } from '../theme';

interface ViewSwitchProps {
  in3d: boolean;
  onChange: (in3d: boolean) => void;
}

/** Changes between the map from above and the 3D map. */
export const ViewSwitch = ({ in3d, onChange }: ViewSwitchProps) => (
  <View style={controls.pill} accessibilityRole="radiogroup">
    {[false, true].map((option) => (
      <Pressable
        key={String(option)}
        accessibilityRole="radio"
        accessibilityState={{ checked: in3d === option }}
        onPress={() => onChange(option)}
        style={[controls.view, in3d === option && controls.viewSelected]}
      >
        <Text style={[controls.viewText, in3d === option && controls.viewTextSelected]}>
          {option ? '3D' : '2D'}
        </Text>
      </Pressable>
    ))}
  </View>
);

export const LocateButton = ({ onPress }: { onPress: () => void }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel="Centre on me"
    onPress={onPress}
    style={[controls.pill, controls.locate]}
  >
    <Icon name="locate" size={22} color={colors.text} />
  </Pressable>
);

export const controls = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    borderRadius: 24,
    backgroundColor: colors.card,
    elevation: 4,
    boxShadow: '0 2px 10px rgba(15, 23, 42, 0.16)',
  },
  view: { width: 48, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  viewSelected: { backgroundColor: colors.text },
  viewText: { fontSize: 15, fontWeight: '700', color: colors.text },
  viewTextSelected: { color: '#fff' },
  locate: { position: 'absolute', right: 16, bottom: 40, width: 48, height: 48, justifyContent: 'center' },
  /** Panel below the map. */
  sheet: {
    gap: 10,
    padding: 20,
    // Room for the raised Record button.
    paddingBottom: 36,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    backgroundColor: colors.card,
    boxShadow: '0 -4px 16px rgba(15, 23, 42, 0.1)',
  },
});
