import { ApiError } from '../api/client';
import type { FitPulseApi, SyncItem } from '../api/fitpulse';
import type { Workout, WorkoutStore } from '../db/workouts';
import { climbsIn } from '../detect/parts';
import { thinRoute } from '../geo';
import { usesGps } from '../types';

/** Server limits: 50 workouts in a batch and 20,000 points in a route. */
const MAX_BATCH = 50;
const MAX_ROUTE_POINTS = 20_000;
/** About 1 MB, so that a batch can get through a slow connection. */
const MAX_BATCH_POINTS = 40_000;

/** What a server from before parts answers to them. */
const UNKNOWN_FIELDS = /^(activity_type: Field required|(parts|climbs): Extra inputs)/;

export type SyncOutcome = 'done' | 'offline' | 'error';

/** Sends finished workouts, oldest first, and records what the server says. */
export class SyncQueue {
  private running: Promise<SyncOutcome> | null = null;
  private again = false;

  constructor(
    private readonly store: WorkoutStore,
    private readonly api: Pick<FitPulseApi, 'sync'>,
    /** ID of the signed-in user, or null. */
    private readonly currentUser: () => string | null,
  ) {}

  /**
   * Send everything that is waiting. Workouts leave the queue only after the server has
   * answered for them. If the answer is lost, they are sent again with the same
   * event_id, which the server counts once.
   */
  flush(): Promise<SyncOutcome> {
    // A workout may finish after the running flush has looked for more.
    if (this.running) this.again = true;
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<SyncOutcome> {
    try {
      do {
        this.again = false;
        let batch = this.nextBatch();
        while (batch.length > 0) {
          await this.send(batch);
          batch = this.nextBatch();
        }
      } while (this.again);
      return 'done';
    } catch (error) {
      return error instanceof ApiError && error.isOffline ? 'offline' : 'error';
    }
  }

  private nextBatch(): SyncItem[] {
    const userId = this.currentUser();
    if (!userId) return [];
    const batch: SyncItem[] = [];
    let points = 0;
    for (const workout of this.store.pending(userId, MAX_BATCH)) {
      const item = this.toItem(workout);
      points += item.route?.length ?? 0;
      if (batch.length > 0 && points > MAX_BATCH_POINTS) break;
      batch.push(item);
    }
    return batch;
  }

  private toItem(workout: Workout): SyncItem {
    const duration = workout.duration_seconds ?? 1;
    const item: SyncItem = {
      event_id: workout.event_id,
      squad_id: workout.squad_id,
      ...(workout.activity_type === 'MIXED'
        ? this.whatWasDone(workout)
        : { activity_type: workout.activity_type }),
      duration_seconds: duration,
      occurred_at: new Date(workout.started_at + duration * 1000).toISOString(),
    };
    if (workout.activity_type === 'STAIRS') {
      return { ...item, distance_meters: 0, floors_climbed: workout.floors_climbed ?? 0 };
    }
    const route = usesGps(workout.activity_type) ? this.store.points(workout.event_id) : [];
    if (route.length < 2) return item.parts ? item : { ...item, distance_meters: 0 };
    const pauses = this.store.pauses(workout);
    return {
      ...item,
      route: thinRoute(route, MAX_ROUTE_POINTS),
      // A server from before pauses refuses this field, so send it only when needed.
      ...(pauses.length > 0 && { pauses }),
    };
  }

  private whatWasDone({ event_id }: Workout): Pick<SyncItem, 'parts' | 'climbs'> {
    const parts = this.store.parts(event_id);
    const tenths = (metres: number) => Math.round(metres * 10) / 10;
    return {
      parts: parts.map(({ kind, from, to, up, down }) => ({
        kind,
        start: from,
        end: to,
        climbed_meters: tenths(up),
        descended_meters: tenths(down),
      })),
      climbs: climbsIn(this.store.climbs(event_id), parts),
    };
  }

  private async send(batch: SyncItem[]): Promise<void> {
    const results = await this.api.sync(batch);
    if (results.length !== batch.length) {
      throw new ApiError('The server did not answer for every workout.', 200);
    }
    let isOldServer = false;
    results.forEach((result, index) => {
      const { event_id: eventId, parts } = batch[index];
      if (result.status === 'accepted') {
        this.store.markSynced(eventId, result.distance_meters, result.xp_earned);
      } else if (parts && UNKNOWN_FIELDS.test(result.detail ?? '')) {
        // The workout waits until the server is updated.
        isOldServer = true;
      } else {
        this.store.markRejected(eventId, result.detail);
      }
    });
    if (isOldServer) throw new ApiError('The server cannot take these workouts yet.', 200);
  }
}
