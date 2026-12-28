import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';

import { formatFloors } from '../format';
import { colors } from '../theme';

const FLOORS_SHOWN = 8;
const GAP = 41;
const CENTER = 170;
const GROUND = 372;
const LANDING = 62;

const yOf = (row: number) => GROUND - row * GAP;

/** Building with its floors pulled apart and the climb as a line going up through them. */
export function ClimbDrawing({ floors }: { floors: number }) {
  // Follow a high climb, with one floor above it still in sight.
  const lowest = Math.max(0, floors - (FLOORS_SHOWN - 2));
  const rows = Array.from({ length: FLOORS_SHOWN }, (_, row) => row);
  // Stairs turn at every floor, so floors that differ by one have opposite landings.
  const landing = (row: number) => ({
    x: CENTER + ((row + lowest) % 2 === 0 ? -LANDING : LANDING),
    y: yOf(row) - 5,
  });
  const climbed = rows.filter((row) => row + lowest <= floors).map(landing);
  const line = `M${climbed.map(({ x, y }) => `${x} ${y}`).join('L')}`;
  const start = climbed[0];
  const now = climbed[climbed.length - 1];

  return (
    <View
      style={styles.frame}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${formatFloors(floors)} climbed`}
    >
      <Svg width="100%" height="100%" viewBox="0 0 372 450">
        {lowest === 0 && (
          <Path
            d={`M${CENTER - 26} ${GROUND + 72}L${CENTER + 170} ${GROUND + 2}L${CENTER + 28} ${GROUND - 60}L${CENTER - 168} ${GROUND + 8}Z`}
            fill={colors.primary}
            fillOpacity={0.2}
            stroke={colors.primary}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
        )}
        {rows.map((row) => (
          <Slab key={row} y={yOf(row)} label={row + lowest === 0 ? 'G' : String(row + lowest)} />
        ))}
        {climbed.length > 1 && (
          <>
            <Path d={line} {...stroke} stroke="#fff" strokeWidth={11} />
            <Path d={line} {...stroke} stroke={colors.primary} strokeWidth={6} />
          </>
        )}
        {lowest === 0 && (
          <Circle cx={start.x} cy={start.y} r={7} fill="#fff" stroke={colors.primary} strokeWidth={4} />
        )}
        <Circle cx={now.x} cy={now.y} r={11} fill={colors.you} stroke="#fff" strokeWidth={4} />
      </Svg>
    </View>
  );
}

const stroke = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

function Slab({ y, label }: { y: number; label: string }) {
  const [left, front, right] = [CENTER - 140, CENTER - 20, CENTER + 140];
  return (
    <>
      <G opacity={0.75} stroke="#8A9AAD">
        <Path d={`M${left} ${y}L${front} ${y + 40}V${y + 49}L${left} ${y + 9}Z`} fill="#D5DEE8" />
        <Path d={`M${front} ${y + 40}L${right} ${y - 6}V${y + 3}L${front} ${y + 49}Z`} fill="#C3CEDA" />
        <Path
          d={`M${left} ${y}L${front} ${y + 40}L${right} ${y - 6}L${CENTER + 20} ${y - 46}Z`}
          fill="#fff"
          strokeLinejoin="round"
        />
      </G>
      <SvgText x={right + 38} y={y} fontSize={15} fontWeight="600" fill={colors.muted}>
        {label}
      </SvgText>
    </>
  );
}

const styles = StyleSheet.create({ frame: { flex: 1, minHeight: 160 } });
