import type { HeightReading } from '../../modules/height-sensor';
import { type Height, HeightSmoother, isLift } from '../height/pressure';

/** Metres of climbing that count as one floor. */
export const CLIMB_PER_FLOOR = 3;

/** The server accepts no more than one floor in this time. */
export const MIN_SECONDS_PER_FLOOR = 3;

/** A smaller change of direction is noise or a landing. */
const TURN_METERS = 1.5;
/** Count a floor slightly early, because readings lag behind and floors differ. */
const EARLY = 0.2;
/** The speed is measured over this much climbing. */
const SPEED_METERS = 2;
const HISTORY_MS = 10_000;

/**
 * Counts floors climbed from air pressure, which falls by about 0.36 hPa a floor.
 *
 * Only changes matter, because the pressure itself depends on the weather. Going down
 * counts nothing, and neither does a lift: it is faster than anyone climbs, or moves
 * without any steps.
 */
export class FloorCounter {
  private readonly smoother = new HeightSmoother(HISTORY_MS);
  private history: Height[] = [];
  private climbing = true;
  private low = 0;
  private peak = 0;
  private counted = 0;

  /** Returns the new floors climbed. */
  add(reading: HeightReading): number {
    const last = this.history.at(-1);
    const entry = this.smoother.add(reading);
    const { height, time } = entry;
    const inLift = this.roseByLift(entry);
    this.history = [...this.history.filter((old) => time - old.time <= HISTORY_MS), entry];

    if (!last || inLift) {
      this.startClimb(height);
      return 0;
    }
    if (!this.climbing) {
      this.low = Math.min(this.low, height);
      if (height - this.low < TURN_METERS) return 0;
      this.climbing = true;
      this.counted = 0;
      this.peak = height;
    } else if (this.peak - height > TURN_METERS) {
      this.climbing = false;
      this.low = height;
      return 0;
    }
    if (this.counted === 0) this.low = Math.min(this.low, height);
    this.peak = Math.max(this.peak, height);
    const floors = Math.max(
      this.counted,
      Math.floor((this.peak - this.low) / CLIMB_PER_FLOOR + EARLY),
    );
    const added = floors - this.counted;
    this.counted = floors;
    return added;
  }

  private startClimb(height: number) {
    this.climbing = true;
    this.low = height;
    this.peak = height;
    this.counted = 0;
  }

  /** Whether a lift brought the phone up the last metres. */
  private roseByLift(now: Height): boolean {
    const below = this.history.findLastIndex((old) => now.height - old.height >= SPEED_METERS);
    return below >= 0 && isLift([...this.history.slice(below), now]);
  }
}
