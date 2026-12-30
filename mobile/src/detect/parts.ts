import { distanceBetween, isPauseBetween } from '../geo';
import type { Climb } from '../height/climbs';
import type { ClimbKind } from '../height/climbTracker';
import type { RoutePoint } from '../types';
import { GAP_SECONDS, type GroundKind } from './activity';

export type PartKind = GroundKind | ClimbKind;

/** One activity within a workout, in seconds since its start. */
export interface Part {
  kind: PartKind;
  from: number;
  to: number;
}

export const PART_LABELS: Record<PartKind, string> = {
  walk: 'Walk',
  run: 'Run',
  cycle: 'Cycle',
  vehicle: 'Vehicle',
  still: 'Standing still',
  stairs: 'Stairs',
  lift: 'Lift',
};

/** Dark enough for white text and for lines on the light map. */
export const PART_COLORS: Record<PartKind, string> = {
  walk: '#0F766E',
  run: '#C2410C',
  cycle: '#1D4ED8',
  vehicle: '#64748B',
  still: '#64748B',
  stairs: '#7E22CE',
  lift: '#9D5C0D',
};

/** Shorter stops, such as at a red light, belong to the activity around them. */
const STOP_SECONDS: Record<GroundKind, number> = {
  still: 0,
  walk: 60,
  run: 60,
  cycle: 120,
  vehicle: 300,
};
/** A stop between two different activities is only the change from one to the other. */
const CHANGE_SECONDS = 20;
/** What is left of an activity beside a climb and is shorter than this was part of the climb. */
const SLIVER_SECONDS = 8;
/** Share of a climb spent riding from which it was a slope. */
const RIDING = 0.8;

type Moment = { seconds: number; kind: GroundKind };

/** Leaves out changes of height during a ride: nobody rides on stairs or in a lift. */
export function withoutSlopes(climbs: Climb[], moments: Moment[]): Climb[] {
  return climbs.filter(({ points }) => {
    const [from, to] = [points[0][0], points[points.length - 1][0]];
    const during = moments.filter(({ seconds }) => seconds >= from && seconds <= to);
    const riding = during.filter(({ kind }) => kind === 'cycle' || kind === 'vehicle');
    return during.length === 0 || riding.length < RIDING * during.length;
  });
}

/** Of a finished workout, the climbs that are among its parts. Old workouts have no parts. */
export const climbsIn = (climbs: Climb[], parts: Part[]): Climb[] =>
  parts.length === 0
    ? climbs
    : climbs.filter(({ kind, points: [[from]] }) =>
        parts.some((part) => part.kind === kind && from >= part.from && from <= part.to));

/** The activities of a workout one after the other, with stairs and lifts at their place. */
export function toParts(moments: Moment[], climbs: Climb[]): Part[] {
  const ground = joinStops(joinMoments(moments));
  const parts = climbs.reduce<Part[]>((rest, { kind, points }) => {
    const [from, to] = [points[0][0], points[points.length - 1][0]];
    const around = rest.flatMap((part): Part[] => [
      { ...part, to: Math.min(part.to, from) },
      { ...part, from: Math.max(part.from, to) },
    ]);
    return [...around.filter((part) => part.to > part.from), { kind, from, to }];
  }, ground);
  return joinSlivers(parts.sort((a, b) => a.from - b.from));
}

function joinMoments(moments: Moment[]): (Part & { kind: GroundKind })[] {
  const parts: (Part & { kind: GroundKind })[] = [];
  for (const { seconds, kind } of moments) {
    const last = parts.at(-1);
    const isLinked = last && seconds - last.to <= GAP_SECONDS;
    if (isLinked) last.to = seconds;
    if (!isLinked || last.kind !== kind) parts.push({ kind, from: seconds, to: seconds });
  }
  return parts;
}

function joinStops(parts: (Part & { kind: GroundKind })[]): Part[] {
  const joined: (Part & { kind: GroundKind })[] = [];
  parts.forEach((part, i) => {
    const last = joined.at(-1);
    const isNext = last && part.from - last.to <= GAP_SECONDS;
    const next = parts[i + 1];
    if (isNext && part.kind === last.kind) {
      last.to = part.to;
    } else if (isNext && part.kind === 'still') {
      const limit = !next || next.kind === last.kind ? STOP_SECONDS[last.kind] : CHANGE_SECONDS;
      if (part.to - part.from < limit) last.to = part.to;
      else joined.push({ ...part });
    } else if (last?.kind === 'still' && isNext && last.to - last.from < CHANGE_SECONDS) {
      // The workout began with a short wait.
      joined[joined.length - 1] = { ...part, from: last.from };
    } else {
      joined.push({ ...part });
    }
  });
  return joined;
}

const isClimb = (kind: PartKind) => kind === 'stairs' || kind === 'lift';

function joinSlivers(parts: Part[]): Part[] {
  const joined: Part[] = [];
  parts.forEach((part, i) => {
    const last = joined.at(-1);
    const next = parts[i + 1];
    const isShort = !isClimb(part.kind) && part.to - part.from < SLIVER_SECONDS;
    if (isShort && last && isClimb(last.kind)) last.to = part.to;
    else if (isShort && next && isClimb(next.kind)) next.from = part.from;
    else if (last && last.kind === part.kind && part.from <= last.to) last.to = part.to;
    else joined.push(part);
  });
  return joined;
}

/** Metres per second that nobody exceeds, so that GPS jumps do not count. */
const FASTEST: Record<PartKind, number> = {
  still: 0, walk: 4, run: 10, cycle: 25, vehicle: 70, stairs: 0, lift: 0,
};

/** Metres covered in one part. */
export function partDistance({ kind, from, to }: Part, route: RoutePoint[], pauses: number[]): number {
  let total = 0;
  let reached: RoutePoint | undefined;
  for (const point of route) {
    if (point[2] < from) continue;
    if (point[2] > to) break;
    if (reached) {
      const step = distanceBetween(reached, point);
      const isBreak = isPauseBetween(reached, point, pauses);
      if (!isBreak && step > FASTEST[kind] * (point[2] - reached[2])) continue;
      if (!isBreak) total += step;
    }
    reached = point;
  }
  return total;
}
