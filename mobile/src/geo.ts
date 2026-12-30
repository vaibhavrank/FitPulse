import type { ActivityType, RoutePoint } from './types';

const EARTH_RADIUS_METERS = 6_371_000;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Metres per second. The server applies the same limits (app/schemas.py). */
const MAX_SPEED: Record<ActivityType, number> = {
  // Its parts have limits of their own (src/detect/measure.ts).
  MIXED: 25, RUN: 10, WALK: 4, CYCLING: 25, HIIT: 10, STAIRS: 0,
};

export function distanceBetween(a: RoutePoint, b: RoutePoint): number {
  const latA = toRadians(a[1]);
  const latB = toRadians(b[1]);
  const h =
    Math.sin((latB - latA) / 2) ** 2 +
    Math.cos(latA) * Math.cos(latB) * Math.sin(toRadians(b[0] - a[0]) / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Whether the user paused between two points that follow each other. */
export const isPauseBetween = (a: RoutePoint, b: RoutePoint, pauses: number[]) =>
  pauses.some((pause) => a[2] <= pause && pause < b[2]);

/**
 * Distance in metres up to each point. Skips GPS jumps and what was covered during a
 * pause, as the server does (app/geo.py).
 */
export function distancesAlong(
  route: RoutePoint[],
  type: ActivityType,
  pauses: number[] = [],
): number[] {
  let total = 0;
  let reached = route[0];
  return route.map((point, i) => {
    if (i === 0) return 0;
    if (pauses.length > 0 && isPauseBetween(route[i - 1], point, pauses)) {
      reached = point;
      return total;
    }
    const step = distanceBetween(reached, point);
    if (step <= MAX_SPEED[type] * (point[2] - reached[2])) {
      total += step;
      reached = point;
    }
    return total;
  });
}

export const routeDistance = (route: RoutePoint[], type: ActivityType, pauses: number[] = []) =>
  distancesAlong(route, type, pauses).at(-1) ?? 0;

/** Keep at most `limit` points, evenly spread, always with the first and last. */
export function thinRoute(route: RoutePoint[], limit: number): RoutePoint[] {
  if (route.length <= limit) return route;
  const step = (route.length - 1) / (limit - 1);
  return Array.from({ length: limit }, (_, i) => route[Math.round(i * step)]);
}
