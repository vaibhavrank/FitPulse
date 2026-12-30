import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';

import { type Climb, FLOOR_METERS, floorLabel, levelAt, levels } from '../height/climbs';
import type { ClimbKind } from '../height/climbTracker';
import { PART_COLORS } from '../detect/parts';
import { colors } from '../theme';

const FLOORS_SHOWN = 8;
const GAP = 41;
const CENTER = 166;
const GROUND = 372;
const LANDING = 62;
/** The lift shaft stands beside the building. */
const SHAFT = { x: 330, width: 34 };
const STEPS = 6;
/** Readings come about once a second, so the way to a new one takes as long. */
const GLIDE_MS = 1000;

type Spot = { x: number; y: number };

interface Props {
  climbs: Climb[];
  /** Shows this moment of the workout, in seconds, instead of the latest. */
  until?: number;
}

/** Building with its floors pulled apart, and the way through it by stairs and lift. */
export function ClimbDrawing({ climbs, until }: Props) {
  const known = useMemo(() => levels(climbs), [climbs]);
  const end = known.at(-1)?.[0] ?? 0;
  const live = useGlide(end, until === undefined);
  const now = until ?? live;

  const metres = levelAt(known, now);
  const climb = climbs.findLast(({ points }) => points[0][0] <= now);
  const kind: ClimbKind = climb?.kind ?? 'stairs';
  const height = metres / FLOOR_METERS;
  const lowest = Math.floor(Math.min(0, ...known.map(([, level]) => level / FLOOR_METERS)) + 0.2);
  // Follow a high climb, with one floor above it still in sight.
  const bottom = Math.max(lowest, height - (FLOORS_SHOWN - 2));
  const yOf = (floor: number) => GROUND - (floor - bottom) * GAP;
  const floors = Array.from({ length: FLOORS_SHOWN }, (_, i) => Math.ceil(bottom - 0.001) + i);

  /** Stairs turn at every floor, so floors that differ by one have opposite landings. */
  const onStairs = (floor: number): Spot => {
    const from = Math.floor(floor);
    const side = Math.abs(from) % 2 === 0 ? -1 : 1;
    return { x: CENTER + side * LANDING * (1 - 2 * (floor - from)), y: yOf(floor) - 5 };
  };
  const inLift = (floor: number): Spot => ({ x: SHAFT.x, y: yOf(floor) - 16 });
  const spot = kind === 'lift' ? inLift(height) : onStairs(height);

  const used = climbs.filter(({ points }) => points[0][0] <= now);
  const ranges = (wanted: ClimbKind) => {
    let index = 0;
    return climbs.flatMap(({ kind: own, points }) => {
      const part = known.slice(index, (index += points.length)).filter(([seconds]) => seconds <= now);
      if (own !== wanted || part.length === 0) return [];
      const heights = part.map(([, level]) => level / FLOOR_METERS);
      if (climb && points === climb.points) heights.push(height);
      return [[Math.min(...heights), Math.max(...heights)]];
    });
  };
  const top = bottom + FLOORS_SHOWN - 1;
  const visible = ([low, high]: number[]) => [Math.max(low, bottom), Math.min(high, top)];
  const stairs = ranges('stairs').map(visible).filter(([low, high]) => high > low);
  const lifts = ranges('lift').map(visible).filter(([low, high]) => high > low);
  const hasLift = used.some((entry) => entry.kind === 'lift');
  const lastLift = known.length > 0 && hasLift ? liftFloor(climbs, known, now) : 0;

  return (
    <View
      style={styles.frame}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${kind === 'lift' ? 'In the lift' : 'On the stairs'}, floor ${floorLabel(metres)} from the start`}
    >
      <Svg width="100%" height="100%" viewBox="0 0 372 450">
        {floors.map((floor) => (
          <Slab key={floor} y={yOf(floor)} label={floor === 0 ? 'Start' : floorLabel(floor * FLOOR_METERS)} />
        ))}
        {stairs.map(([low, high], i) => {
          const line = steps(low, high, onStairs);
          return (
            <G key={i}>
              <Path d={line} {...stroke} stroke="#fff" strokeWidth={10} />
              <Path d={line} {...stroke} stroke={PART_COLORS.stairs} strokeWidth={5} />
            </G>
          );
        })}
        {hasLift && (
          <>
            <Rect
              x={SHAFT.x - SHAFT.width / 2}
              y={yOf(top) - 34}
              width={SHAFT.width}
              height={GROUND - yOf(top) + 40}
              rx={6}
              fill="#BFDBFE"
              fillOpacity={0.35}
              stroke="#8A9AAD"
              strokeWidth={2}
            />
            {lifts.map(([low, high], i) => (
              <Path
                key={i}
                d={`M${SHAFT.x} ${inLift(low).y}V${inLift(high).y}`}
                stroke={PART_COLORS.lift}
                strokeOpacity={0.35}
                strokeWidth={6}
                strokeLinecap="round"
              />
            ))}
            {lastLift >= bottom - 0.2 && lastLift <= top && (
              <Rect
                x={SHAFT.x - SHAFT.width / 2 + 3}
                y={inLift(lastLift).y - 15}
                width={SHAFT.width - 6}
                height={31}
                rx={4}
                fill="#fff"
                stroke={PART_COLORS.lift}
                strokeWidth={3}
              />
            )}
          </>
        )}
        <Circle cx={spot.x} cy={spot.y} r={11} fill={colors.you} stroke="#fff" strokeWidth={4} />
      </Svg>
    </View>
  );
}

/** Where the lift is: with the user, or on the floor where the user left it. */
function liftFloor(climbs: Climb[], known: [number, number][], now: number): number {
  let index = 0;
  let floor = 0;
  for (const { kind, points } of climbs) {
    const own = known.slice(index, (index += points.length));
    if (kind === 'lift' && own[0][0] <= now) floor = levelAt(own, now) / FLOOR_METERS;
  }
  return floor;
}

/** A line that goes up in steps. */
function steps(low: number, high: number, spotAt: (floor: number) => Spot): string {
  const first = spotAt(low);
  let line = `M${first.x} ${first.y}`;
  for (let i = Math.floor(low * STEPS) + 1; ; i++) {
    const next = spotAt(Math.min(high, i / STEPS));
    line += `H${next.x}V${next.y}`;
    if (i / STEPS >= high) return line;
  }
}

/** Follows a time that grows in jumps, smoothly. */
function useGlide(target: number, enabled: boolean): number {
  const [shown, setShown] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    if (!enabled) return;
    const from = current.current;
    // After a long time in another app, do not replay what was missed.
    if (target <= from || target - from > 15) {
      current.current = target;
      setShown(target);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      const part = Math.min(1, (Date.now() - start) / GLIDE_MS);
      current.current = from + (target - from) * part;
      setShown(current.current);
      if (part === 1) clearInterval(timer);
    }, 50);
    return () => clearInterval(timer);
  }, [target, enabled]);
  return shown;
}

const stroke = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

function Slab({ y, label }: { y: number; label: string }) {
  const [left, front, right] = [CENTER - 125, CENTER - 20, CENTER + 125];
  return (
    <>
      <G opacity={0.75} stroke="#8A9AAD">
        <Path d={`M${left} ${y}L${front} ${y + 38}V${y + 47}L${left} ${y + 9}Z`} fill="#D5DEE8" />
        <Path d={`M${front} ${y + 38}L${right} ${y - 6}V${y + 3}L${front} ${y + 47}Z`} fill="#C3CEDA" />
        <Path
          d={`M${left} ${y}L${front} ${y + 38}L${right} ${y - 6}L${CENTER + 20} ${y - 44}Z`}
          fill="#fff"
          strokeLinejoin="round"
        />
      </G>
      <SvgText x={2} y={y + 4} fontSize={13} fontWeight="600" fill={colors.muted}>
        {label}
      </SvgText>
    </>
  );
}

const styles = StyleSheet.create({ frame: { flex: 1, minHeight: 160 } });
