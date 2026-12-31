import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { colors } from '../theme';
import { busiestHours, formatHour } from './insights';

const WIDTH = 312;
const HEIGHT = 124;
const LINE_SPACE = 4;

/** Today's floors as a staircase with one step for each hour. The busiest hours are lit. */
export function ClimbChart({ hourly, hour }: { hourly: number[]; hour: number }) {
  const total = hourly.reduce((sum, floors) => sum + floors, 0);
  if (total === 0) return null;
  const first = Math.min(6, hourly.findIndex((floors) => floors > 0), hour);
  const x = (at: number) => ((at - first) / (hour - first + 1)) * WIDTH;
  const y = (floors: number) =>
    HEIGHT - LINE_SPACE - (floors / total) * (HEIGHT - 2 * LINE_SPACE);

  const steps = (from: number, to: number) => {
    let reached = hourly.slice(0, from).reduce((sum, floors) => sum + floors, 0);
    let path = '';
    for (let at = from; at <= to; at++) {
      reached += hourly[at];
      path += at === from ? `M${x(at)} ${y(reached)}` : `V${y(reached)}`;
      path += `H${x(at + 1)}`;
    }
    return path;
  };
  const area = (from: number, to: number) => `${steps(from, to)}V${HEIGHT}H${x(from)}Z`;
  const busiest = busiestHours(hourly);

  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Chart of your climb through the day">
      <Svg
        width="100%"
        height={HEIGHT}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
      >
        <Path d={area(first, hour)} fill="#334155" />
        {busiest && (
          <Path d={area(busiest.from, Math.min(busiest.to - 1, hour))} fill={colors.trail} />
        )}
        <Path d={steps(first, hour)} fill="none" stroke="#fff" strokeWidth={2.5} />
      </Svg>
      <View style={styles.axis}>
        <Text style={styles.hour}>{formatHour(first)}</Text>
        <Text style={styles.hour}>{formatHour(hour + 1)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  hour: { fontSize: 13, color: '#CBD5E1' },
});
