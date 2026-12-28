import type { ActivityType, RoutePoint } from './types';

const EARTH_RADIUS_METERS = 6_371_000;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Metres per second. The server applies the same limits (app/schemas.py). */
const MAX_SPEED: Record<ActivityType, number> = { RUN: 10, WALK: 4, CYCLING: 25, HIIT: 10, STAIRS: 0 };

export function distanceBetween(a: RoutePoint, b: RoutePoint): number {
  const latA = toRadians(a[1]);
  const latB = toRadians(b[1]);
  const h =
    Math.sin((latB - latA) / 2) ** 2 +
    Math.cos(latA) * Math.cos(latB) * Math.sin(toRadians(b[0] - a[0]) / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Live distance in metres, skipping GPS jumps as the server does (app/geo.py). */
export function routeDistance(route: RoutePoint[], type: ActivityType): number {
  let total = 0;
  let previous = route[0];
  for (const point of route.slice(1)) {
    const step = distanceBetween(previous, point);
    if (step <= MAX_SPEED[type] * (point[2] - previous[2])) {
      total += step;
      previous = point;
    }
  }
  return total;
}

/** Keep at most `limit` points, evenly spread, always with the first and last. */
export function thinRoute(route: RoutePoint[], limit: number): RoutePoint[] {
  if (route.length <= limit) return route;
  const step = (route.length - 1) / (limit - 1);
  return Array.from({ length: limit }, (_, i) => route[Math.round(i * step)]);
}
