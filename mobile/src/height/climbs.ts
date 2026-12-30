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
/** Points are recorded up to this error, so indoors GPS can stray that far. */
const GPS_ERROR_METERS = 35;
/** The pace before a climb is measured over this time. */
const BEFORE_SECONDS = 15;
/** Metres per second. Slower than this, a pace says nothing; GPS strays as fast. */
const WALKING = 0.8;
/** Nobody goes this fast on stairs, so a rise at first is taken for a hill. */
const FAST = 2.5;
const GPS_LOST_SECONDS = 10;

/** Leaves out climbs during which the user simply went on: those are hills. */
export function withoutHills(climbs: Climb[], route: RoutePoint[]): Climb[] {
  return climbs.filter((climb) => !isHill(climb, route));
}

function isHill({ points }: Climb, route: RoutePoint[]): boolean {
  const [from, to] = [points[0][0], points[points.length - 1][0]];
  const start = route.findLast((point) => point[2] <= from);
  if (!start) return false;
  // Without a recent point, the pace before is unknown and counts as standing still.
  const earlier =
    route.find((point) => point[2] >= from - BEFORE_SECONDS && point[2] <= start[2]) ?? start;
  const before = pace(earlier, start);
  const end = route.findLast((point) => point[2] <= to)!;
  if (end === start) return before.speed > FAST && to - start[2] < GPS_LOST_SECONDS;

  const during = pace(start, end);
  const heights = points.map(([, metres]) => metres);
  const rise = Math.max(...heights) - Math.min(...heights);
  if (during.metres > Math.max(GPS_ERROR_METERS, rise / HILL_SLOPE)) return true;
  // Someone who takes the stairs slows down. GPS that strays rarely goes the same way as before.
  const wentOn =
    before.speed > WALKING &&
    before.east * during.east + before.north * during.north > 0.6 * before.speed ** 2;
  return wentOn;
}

/** Straight from one point to another, in metres and metres per second. */
function pace(a: RoutePoint, b: RoutePoint) {
  const metres = distanceBetween(a, b);
  const seconds = Math.max(1, b[2] - a[2]);
  const north = distanceBetween(a, [a[0], b[1], 0]) * Math.sign(b[1] - a[1]);
  const east = distanceBetween(a, [b[0], a[1], 0]) * Math.sign(b[0] - a[0]);
  return { metres, speed: metres / seconds, north: north / seconds, east: east / seconds };
}

/** The last point up to a time, or the first point of all. */
export const positionAt = (route: RoutePoint[], seconds: number): RoutePoint | undefined =>
  route.findLast((point) => point[2] <= seconds) ?? route[0];
