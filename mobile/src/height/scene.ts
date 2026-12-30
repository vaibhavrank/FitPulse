import { distanceBetween, isPauseBetween, thinRoute } from '../geo';
import type { RoutePoint } from '../types';
import { type Climb, levels, positionAt, withoutHills } from './climbs';
import type { ClimbKind } from './climbTracker';

const MAX_DRAWN_POINTS = 2000;
/** Climbs closer together than this are in the same building, and GPS is unsure indoors. */
const SAME_PLACE_METERS = 40;

/** A climb at its place on the map. */
export interface PlacedClimb {
  kind: ClimbKind;
  place: [longitude: number, latitude: number];
  /** Metres above the lowest place of the workout, by time. */
  levels: [seconds: number, metres: number][];
}

export interface Scene {
  /** The route, with a 1 as fourth value at the first point after a pause. */
  path: number[][];
  climbs: PlacedClimb[];
  /** Where the workout began, in metres above its lowest place. */
  start: number;
}

/**
 * What the map page draws. During a climb the route stays at one place, because GPS strays.
 * `near` is where the user probably is while GPS has not found them, as is usual indoors.
 */
export function toScene(
  recorded: RoutePoint[],
  pauses: number[],
  found: Climb[],
  near: [longitude: number, latitude: number] | null = null,
): Scene {
  const route: RoutePoint[] =
    recorded.length === 0 && near && found.length > 0 ? [[...near, 0]] : recorded;
  if (route.length === 0) return { path: [], climbs: [], start: 0 };
  const climbs = withoutHills(found, route);
  const known = levels(climbs);
  const lowest = Math.min(0, ...known.map(([, metres]) => metres));

  let from = 0;
  let last: RoutePoint | undefined;
  const placed = climbs.map(({ kind, points }): PlacedClimb => {
    const here = positionAt(route, points[0][0])!;
    if (!last || distanceBetween(last, here) > SAME_PLACE_METERS) last = here;
    const own = known.slice(from, (from += points.length));
    return {
      kind,
      place: [last[0], last[1]],
      levels: own.map(([seconds, metres]) => [seconds, metres - lowest]),
    };
  });

  const outside = thinRoute(route, MAX_DRAWN_POINTS).filter(
    ([, , seconds]) =>
      !placed.some((climb) => seconds >= climb.levels[0][0] && seconds <= climb.levels.at(-1)![0]),
  );
  const inside = placed.flatMap(({ place, levels: own }) =>
    own.map(([seconds]): RoutePoint => [...place, seconds]),
  );
  const all = [...outside, ...inside]
    .sort((a, b) => a[2] - b[2])
    .filter((point, i, sorted) => i === 0 || point[2] > sorted[i - 1][2]);
  return {
    path: all.map((point, i) =>
      i > 0 && isPauseBetween(all[i - 1], point, pauses) ? [...point, 1] : point,
    ),
    climbs: placed,
    start: 0 - lowest,
  };
}
