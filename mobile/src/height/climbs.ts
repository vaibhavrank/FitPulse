import { distanceBetween } from '../geo';
import type { RoutePoint } from '../types';
import type { ClimbKind } from './climbTracker';

/** A floor is about this high. Real floors differ, so counts are estimates. */
export const FLOOR_METERS = 3;

/** Stairs or a ride in a lift, up, down or both. */
export interface Climb {
  kind: ClimbKind;
  /** Seconds since the start of the workout, and metres since the start of the climb. */
  points: [seconds: number, metres: number][];
}

/** Metres above where the workout began, by time. Ignores hills between the climbs. */
export function levels(climbs: Climb[]): [seconds: number, metres: number][] {
  let reached = 0;
  return climbs.flatMap(({ points }) => {
    const start = reached;
    reached += points[points.length - 1][1];
    return points.map(([seconds, metres]): [number, number] => [seconds, start + metres]);
  });
}

/** Height at a time, evenly between the known ones. */
export function levelAt(known: [number, number][], seconds: number): number {
  const next = known.findIndex(([time]) => time > seconds);
  if (next === -1) return known.at(-1)?.[1] ?? 0;
  if (next === 0) return known[0][1];
  const [from, to] = [known[next - 1], known[next]];
  return from[1] + ((to[1] - from[1]) * (seconds - from[0])) / (to[0] - from[0]);
}

/** Metres up and down by stairs, and by lift in either direction. */
export function totals(climbs: Climb[]) {
  const sum = { up: 0, down: 0, lift: 0 };
  for (const { kind, points } of climbs) {
    // Small wobbles would add up, so only turns of more than a metre count.
    let turn = points[0][1];
    const moves: number[] = [];
    for (const [, metres] of points.slice(1)) {
      const move = metres - turn;
      const last = moves.at(-1) ?? 0;
      if (last !== 0 && Math.sign(move) === Math.sign(last)) moves[moves.length - 1] += move;
      else if (Math.abs(move) > 1) moves.push(move);
      else continue;
      turn = metres;
    }
    for (const move of moves) {
      if (kind === 'lift') sum.lift += Math.abs(move);
      else if (move > 0) sum.up += move;
      else sum.down -= move;
    }
  }
  return sum;
}

export const toFloors = (metres: number) => Math.round(metres / FLOOR_METERS);

/** "+2", "−1" or "0" floors from where the workout began. */
export function floorLabel(metres: number): string {
  const floors = toFloors(metres);
  if (floors === 0) return '0';
  return `${floors > 0 ? '+' : '−'}${Math.abs(floors)}`;
}

/** Stairs rise about 0.6 m for each metre ahead; few roads rise more than 0.15 m. */
const HILL_SLOPE = 0.3;
/** GPS moves this much indoors even when the user does not. */
const GPS_ERROR_METERS = 15;

/** Leaves out climbs during which the user went too far for stairs: those are hills. */
export function withoutHills(climbs: Climb[], route: RoutePoint[]): Climb[] {
  return climbs.filter(({ points }) => {
    const [from, to] = [points[0], points[points.length - 1]];
    const start = positionAt(route, from[0]);
    const end = positionAt(route, to[0]);
    if (!start || !end) return true;
    const heights = points.map(([, metres]) => metres);
    const rise = Math.max(...heights) - Math.min(...heights);
    return distanceBetween(start, end) <= Math.max(GPS_ERROR_METERS, rise / HILL_SLOPE);
  });
}

/** The last point up to a time, or the first point of all. */
export const positionAt = (route: RoutePoint[], seconds: number): RoutePoint | undefined =>
  route.findLast((point) => point[2] <= seconds) ?? route[0];
