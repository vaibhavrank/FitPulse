import type { HeightReading } from '../../modules/height-sensor';
import { type Height, HeightSmoother, isLift } from './pressure';

export type ClimbKind = 'stairs' | 'lift';

/** Metres up or down within HISTORY_MS that are a climb, not weather or a door. */
const CLIMB_METERS = 1.8;
const HISTORY_MS = 12_000;
/** A climb ends when the height has changed by less than this for some time. */
const LEVEL_METERS = 0.7;
const LEVEL_MS = 6000;
/** The kind may still be wrong until then, for example after walking into a lift. */
const UNSURE_MS = 5000;
/** The kind is judged over this time, and a new one must last as long. */
const KIND_MS = 4000;
const NOISE_METERS = 0.4;
const POINT_MS = 1000;

/** What changed: a new climb or more of the one before. */
export interface ClimbUpdate {
  isNew: boolean;
  /** Of the whole climb. */
  kind: ClimbKind;
  points: { height: number; time: number }[];
}

/** Finds stairs and lifts, up and down, in the height of the phone. */
export class ClimbTracker {
  private readonly smoother = new HeightSmoother(HISTORY_MS);
  private history: Height[] = [];
  private climb: { kind: ClimbKind; since: number; saved: number; changing: number | null } | null =
    null;

  /** Returns what to save, or null while nothing happens. */
  add(reading: HeightReading): ClimbUpdate | null {
    const now = this.smoother.add(reading);
    if (now.time - (this.history.at(-1)?.time ?? now.time) > HISTORY_MS) {
      this.history = [];
      this.climb = null;
    }
    this.history = [...this.history.filter((old) => now.time - old.time <= HISTORY_MS), now];
    if (!this.climb) return this.begin(now);

    const recent = this.since(now.time - LEVEL_MS);
    const heights = recent.map((entry) => entry.height);
    if (Math.max(...heights) - Math.min(...heights) < LEVEL_METERS) {
      this.climb = null;
      // What came before is done, and must not start a climb again.
      this.history = [now];
      return null;
    }
    return this.go(now);
  }

  private begin(now: Height): ClimbUpdate | null {
    const furthest = this.history.reduce((best, entry) =>
      Math.abs(now.height - entry.height) > Math.abs(now.height - best.height) ? entry : best,
    );
    if (Math.abs(now.height - furthest.height) < CLIMB_METERS) return null;
    // Noise can make an earlier moment the furthest; the climb began when the height left it.
    const start = this.history.findLast(
      (entry) => Math.abs(entry.height - furthest.height) < NOISE_METERS,
    )!;
    const heights = this.since(start.time);
    const kind = isLift(heights) ? 'lift' : 'stairs';
    this.climb = { kind, since: now.time, saved: now.time, changing: null };
    const points = everySecond(heights);
    points[0].height = furthest.height;
    return { isNew: true, kind, points };
  }

  private go(now: Height): ClimbUpdate | null {
    const climb = this.climb!;
    const recent = this.since(now.time - KIND_MS);
    const isMoving = Math.abs(now.height - recent[0].height) > LEVEL_METERS;
    const kind = !isMoving ? climb.kind : isLift(recent) ? 'lift' : 'stairs';
    if (kind === climb.kind) {
      climb.changing = null;
    } else if (now.time - climb.since < UNSURE_MS) {
      climb.kind = kind;
    } else {
      climb.changing ??= now.time;
      if (now.time - climb.changing >= KIND_MS) {
        this.climb = { kind, since: now.time, saved: now.time, changing: null };
        return { isNew: true, kind, points: everySecond(this.since(climb.saved)) };
      }
    }
    if (now.time - climb.saved < POINT_MS) return null;
    climb.saved = now.time;
    return { isNew: false, kind: climb.kind, points: [{ height: now.height, time: now.time }] };
  }

  private since(time: number) {
    return this.history.filter((entry) => entry.time >= time);
  }
}

/** About one point a second, always with the first and last. */
function everySecond(heights: Height[]) {
  let saved = -Infinity;
  return heights
    .filter(({ time }, i) => {
      if (time - saved < POINT_MS && i < heights.length - 1) return false;
      saved = time;
      return true;
    })
    .map(({ height, time }) => ({ height, time }));
}
