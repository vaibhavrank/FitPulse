import { distanceBetween, isPauseBetween } from '../geo';
import { type Climb, rises } from '../height/climbs';
import type { RoutePoint } from '../types';
import type { Moment } from './activity';
import { isClimb, type Part, type PartKind } from './parts';

export interface Heights {
  /** Metres climbed and descended. */
  up: number;
  down: number;
}

export interface MeasuredPart extends Part, Heights {
  /** Distance in metres. */
  metres: number;
}

/**
 * Metres per second that nobody exceeds, so that GPS jumps do not count. In the other
 * kinds the user stays at one place, and what GPS says there is error.
 */
const FASTEST: Partial<Record<PartKind, number>> = { walk: 4, run: 10, cycle: 25, vehicle: 70 };
/** A smaller change of height between two turns is noise or wind. */
const HILL_METERS = 2;

/**
 * Distances in metres: of each part, and up to each point without what was covered in a
 * vehicle. The way between parts counts as walked. The server measures in the same way
 * (app/parts.py).
 */
export function measureDistance(parts: Part[], route: RoutePoint[], pauses: number[]) {
  const metres = parts.map(() => 0);
  let total = 0;
  let reached = route[0];
  let next = 0;
  const along = route.map((point, i) => {
    if (i === 0) return 0;
    // At the moment of a change, the way there belongs to the part before.
    while (next < parts.length && parts[next].to < point[2]) next++;
    const index = next < parts.length && parts[next].from < point[2] ? next : -1;
    const fastest = FASTEST[parts[index]?.kind ?? 'walk'];
    if (!fastest || isPauseBetween(route[i - 1], point, pauses)) {
      reached = point;
      return total;
    }
    const step = distanceBetween(reached, point);
    if (step > fastest * (point[2] - reached[2])) return total;
    reached = point;
    if (index >= 0) metres[index] += step;
    if (parts[index]?.kind !== 'vehicle') total += step;
    return total;
  });
  return { metres, along, total };
}

/** Height gained and lost in a part: on stairs, in a lift, or over hills. */
export function measureHeights(
  { kind, from, to }: Part,
  moments: Moment[],
  climbs: Climb[],
  pauses: number[],
): Heights {
  if (isClimb(kind)) {
    const own = climbs.filter(
      (climb) => climb.kind === kind && climb.points[0][0] >= from && climb.points[0][0] < to,
    );
    return sum(own.map(({ points }) => rises(points.map(([, metres]) => metres), 1)));
  }
  if (kind === 'still') return { up: 0, down: 0 };
  // Nobody knows how the height changed during a pause.
  const stretches: number[][] = [[]];
  let last = from;
  for (const { seconds, height } of moments) {
    if (seconds < from || seconds > to || height === null) continue;
    if (pauses.some((pause) => last <= pause && pause < seconds)) stretches.push([]);
    stretches[stretches.length - 1].push(height);
    last = seconds;
  }
  return sum(stretches.map((heights) => rises(heights, HILL_METERS)));
}

function sum(all: Heights[]): Heights {
  return all.reduce(
    (total, { up, down }) => ({ up: total.up + up, down: total.down + down }),
    { up: 0, down: 0 },
  );
}
