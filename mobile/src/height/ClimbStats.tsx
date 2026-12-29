import { Text } from 'react-native';

import { styles } from '../components/ui';
import { type Climb, toFloors, totals } from './climbs';

/** "Stairs 4 up, 2 down · Lift 6 floors", or nothing without any. */
export function ClimbStats({ climbs }: { climbs: Climb[] }) {
  const { up, down, lift } = totals(climbs);
  const [floorsUp, floorsDown, byLift] = [up, down, lift].map(toFloors);
  const stairs = [
    ...(floorsUp > 0 ? [`${floorsUp} up`] : []),
    ...(floorsDown > 0 ? [`${floorsDown} down`] : []),
  ];
  const parts = [
    ...(stairs.length > 0 ? [`Stairs: ${stairs.join(', ')}`] : []),
    ...(byLift > 0 ? [`Lift: ${byLift} ${byLift === 1 ? 'floor' : 'floors'}`] : []),
  ];
  return parts.length > 0 ? <Text style={styles.text}>{parts.join(' · ')}</Text> : null;
}
