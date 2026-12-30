import type { HeightReading, SensorReading } from '../../modules/height-sensor';
import type { Workout, WorkoutStore } from '../db/workouts';
import { ActivityDetector, type Moment } from '../detect/activity';
import { type Heights, measureHeights } from '../detect/measure';
import { type Part, toParts, withoutSlopes } from '../detect/parts';
import { type Position, SpeedMeter } from '../detect/speed';
import { type MotionSample, StepMeter } from '../detect/steps';
import { type Climb, withoutHills } from '../height/climbs';
import { ClimbTracker } from '../height/climbTracker';
import { HeightSmoother } from '../height/pressure';
import { FloorCounter } from '../stairs/floorCounter';

/** The part of the Android module that is used here, so that tests can supply a phone. */
export interface Sensor {
  isAvailable(): boolean;
  addListener(event: 'reading', listener: (reading: SensorReading) => void): { remove(): void };
}

const MOMENT_MS = 1000;
const HEIGHT_GAP_MS = 10_000;

/**
 * Records movement, stairs and lifts of the workout in progress. It belongs to no screen,
 * so it goes on while the user looks at another tab. The sensors keep the processor awake,
 * so they stop during a pause and when the workout ends.
 */
export class WorkoutSensor {
  private subscription: { remove(): void } | null = null;
  private workout: Workout | null = null;
  private climbs = new ClimbTracker();
  private floors = new FloorCounter();
  private steps = new StepMeter();
  private speed = new SpeedMeter();
  private smoother = new HeightSmoother(HEIGHT_GAP_MS);
  private height: number | null = null;
  private moments: Moment[] = [];
  private detector = new ActivityDetector();
  private lastMoment = -Infinity;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: WorkoutStore,
    private readonly sensor: Sensor | null,
  ) {}

  /** Whether the phone can measure height. */
  hasPressure(): boolean {
    try {
      return this.sensor?.isAvailable() ?? false;
    } catch {
      return false;
    }
  }

  /** Start or stop as the workout in progress needs. Call it whenever that has changed. */
  update() {
    const workout = this.store.current();
    const isRunning = workout !== null && !this.store.isPaused(workout.event_id);
    if (workout?.event_id !== this.workout?.event_id) {
      this.stop();
      this.moments = workout ? this.store.moments(workout.event_id) : [];
      this.detector = new ActivityDetector(this.moments);
    }
    this.workout = workout;
    if (!isRunning) return this.stop();
    if (this.subscription || !this.sensor) return;
    // Height, floors and steps must not go on from before a pause.
    this.climbs = new ClimbTracker();
    this.floors = new FloorCounter();
    this.steps = new StepMeter();
    this.speed = new SpeedMeter();
    this.smoother = new HeightSmoother(HEIGHT_GAP_MS);
    this.height = null;
    this.lastMoment = -Infinity;
    this.subscription = this.sensor.addListener('reading', (reading) => this.read(reading));
  }

  private stop() {
    this.subscription?.remove();
    this.subscription = null;
  }

  addPositions(positions: Position[]) {
    this.speed.add(positions, Date.now());
  }

  /** Calls back each time something was saved. Returns how to end that. */
  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** The activities so far, with the stairs and lifts that are no slopes, and their heights. */
  parts(eventId: string): (Part & Heights)[] {
    if (this.workout?.event_id !== eventId) return [];
    const climbs = this.climbsOf(eventId);
    const pauses = this.store.pauses(this.workout);
    return toParts(this.detector.read(), climbs).map((part) => ({
      ...part,
      ...measureHeights(part, this.moments, climbs, pauses),
    }));
  }

  /** Stairs and lifts so far. */
  climbsOf(eventId: string): Climb[] {
    const found = this.store.climbs(eventId);
    if (found.length === 0) return found;
    const climbs = withoutHills(found, this.store.points(eventId));
    return this.workout?.event_id === eventId ? withoutSlopes(climbs, this.detector.read()) : climbs;
  }

  private read({ pressure, motion, samples, time }: SensorReading) {
    const workout = this.workout;
    if (!workout) return;
    const changed = [
      pressure !== null && this.measureHeight(workout, { pressure, motion, time }),
      this.measureMotion(workout, samples, time),
    ];
    if (changed.includes(true)) this.listeners.forEach((listener) => listener());
  }

  private measureHeight(workout: Workout, reading: HeightReading): boolean {
    this.height = this.smoother.add(reading).height;
    const update = this.climbs.add(reading);
    if (update) this.store.addClimb(workout.event_id, update);
    const floors = workout.activity_type === 'STAIRS' ? this.floors.add(reading) : 0;
    if (floors > 0) this.store.addFloors(workout.event_id, floors);
    return update !== null || floors > 0;
  }

  private measureMotion(workout: Workout, samples: number[], time: number): boolean {
    const pairs: MotionSample[] = [];
    for (let i = 0; i + 1 < samples.length; i += 2) pairs.push([samples[i], samples[i + 1]]);
    this.steps.add(pairs);
    if (time - this.lastMoment < MOMENT_MS) return false;
    const motion = this.steps.read();
    if (!motion) return false;
    this.lastMoment = time;
    const moment = { ...motion, speed: this.speed.read(time), height: this.height };
    const saved = this.store.addMoment(workout.event_id, moment, time);
    if (saved) {
      this.moments.push(saved);
      this.detector.add(saved);
    }
    return saved !== null;
  }
}
