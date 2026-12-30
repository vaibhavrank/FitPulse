import type { Part, PartKind } from '../detect/parts';
import { formatDistance, formatDuration, formatFloors } from '../format';
import { type Climb, toFloors } from '../height/climbs';

/** A part of a workout as a replay needs it. What was not measured is left out. */
export interface ReplayedPart extends Part {
  metres?: number;
  /** Metres climbed and descended. */
  up?: number;
  down?: number;
}

/** GPS says nothing about distance in these. */
const IN_ONE_PLACE: PartKind[] = ['still', 'stairs', 'lift'];
/** Less than this is noise, and not worth telling. */
const HILL_METERS = 5;

/** From when to when, and how far or how high: "02:10 – 04:15 · 0.35 km". */
export function describePart(part: ReplayedPart, climbs: Climb[]): string {
  const { kind, from, to, metres = 0, up = 0, down = 0 } = part;
  const details = [`${formatDuration(from)} – ${formatDuration(to)}`];
  if (kind === 'stairs' || kind === 'lift') {
    const height = risen(part, climbs);
    const floors = Math.abs(toFloors(height));
    if (floors > 0) details.push(`${formatFloors(floors)} ${height > 0 ? 'up' : 'down'}`);
    return details.join(' · ');
  }
  if (!IN_ONE_PLACE.includes(kind) && metres > 0) details.push(formatDistance(metres));
  if (up >= HILL_METERS) details.push(`${Math.round(up)} m up`);
  if (down >= HILL_METERS) details.push(`${Math.round(down)} m down`);
  return details.join(' · ');
}

/** Metres between the start and the end of the climbs that make up a part. */
function risen({ kind, from, to }: Part, climbs: Climb[]): number {
  return climbs
    .filter((climb) => climb.kind === kind && climb.points[0][0] >= from && climb.points[0][0] <= to)
    .reduce((sum, { points }) => sum + points[points.length - 1][1] - points[0][1], 0);
}

/** Index of the part at a time; between two parts, the one before. -1 before the first. */
export const partIndexAt = (parts: Part[], seconds: number): number =>
  parts.findLastIndex(({ from }) => from <= seconds);
