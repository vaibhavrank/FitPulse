import type { ActivityRecord, ServerPart } from '../api/fitpulse';
import type { Moment } from '../detect/activity';
import type { MeasuredPart } from '../detect/measure';
import type { Climb } from '../height/climbs';
import type { ClimbKind, ClimbUpdate } from '../height/climbTracker';
import type { ActivityType, RoutePoint } from '../types';

/** The part of expo-sqlite that is used here, so that tests can supply real SQLite. */
export interface Database {
  execSync(sql: string): void;
  runSync(sql: string, params: (string | number | null)[]): unknown;
  getAllSync<T>(sql: string, params: (string | number | null)[]): T[];
  withTransactionSync(task: () => void): void;
}

/**
 * recording: in progress. pending: finished, not sent yet.
 * synced: accepted by the server. rejected: refused by the server.
 */
export type WorkoutStatus = 'recording' | 'pending' | 'synced' | 'rejected';

export interface Workout {
  event_id: string;
  user_id: string;
  squad_id: string;
  activity_type: ActivityType;
  started_at: number;
  duration_seconds: number | null;
  status: WorkoutStatus;
  distance_meters: number | null;
  xp_earned: number | null;
  detail: string | null;
  /** Only for stairs. */
  floors_climbed: number | null;
}

interface Break {
  paused_at: number;
  resumed_at: number | null;
}

/** The server accepts workouts of up to 24 hours. */
const MAX_DURATION_SECONDS = 24 * 60 * 60;
/** Movement takes about 150 KB an hour, so only the latest workouts keep it. */
const WORKOUTS_WITH_MOTION = 20;

/** Workouts and settings on the phone. Everything is on disk before it is used. */
export class WorkoutStore {
  constructor(private readonly db: Database) {
    db.execSync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS workouts (
        event_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        squad_id TEXT NOT NULL,
        activity_type TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        duration_seconds INTEGER,
        status TEXT NOT NULL,
        distance_meters REAL,
        xp_earned INTEGER,
        detail TEXT,
        floors_climbed INTEGER
      );
      -- At most one workout can be in progress.
      CREATE UNIQUE INDEX IF NOT EXISTS one_recording
        ON workouts (status) WHERE status = 'recording';
      CREATE TABLE IF NOT EXISTS points (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL,
        longitude REAL NOT NULL,
        latitude REAL NOT NULL,
        seconds REAL NOT NULL
      );
      CREATE INDEX IF NOT EXISTS points_by_workout ON points (event_id, id);
      -- Times in milliseconds. A pause that is still going on has no resumed_at.
      CREATE TABLE IF NOT EXISTS pauses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL,
        paused_at INTEGER NOT NULL,
        resumed_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS pauses_by_workout ON pauses (event_id, id);
      -- Stairs and lifts. The server does not get them, so they stay after a workout is sent.
      CREATE TABLE IF NOT EXISTS climbs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL,
        kind TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS climbs_by_workout ON climbs (event_id, id);
      -- Height in metres by air pressure. Only differences within a climb mean something.
      CREATE TABLE IF NOT EXISTS climb_points (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        climb_id INTEGER NOT NULL,
        seconds REAL NOT NULL,
        height REAL NOT NULL
      );
      CREATE INDEX IF NOT EXISTS points_by_climb ON climb_points (climb_id, id);
      -- What the phone noticed each second, from which the activity is worked out.
      CREATE TABLE IF NOT EXISTS motion (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL,
        seconds REAL NOT NULL,
        cadence REAL,
        shake REAL NOT NULL,
        speed REAL,
        height REAL
      );
      CREATE INDEX IF NOT EXISTS motion_by_workout ON motion (event_id, id);
      -- The activities within a finished workout. The server measures them again.
      CREATE TABLE IF NOT EXISTS parts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        from_seconds REAL NOT NULL,
        to_seconds REAL NOT NULL,
        metres REAL NOT NULL,
        up REAL NOT NULL DEFAULT 0,
        down REAL NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS parts_by_workout ON parts (event_id, id);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    // Phones that had an earlier version have tables without these columns.
    this.addColumn('workouts', 'floors_climbed', 'INTEGER');
    this.addColumn('motion', 'height', 'REAL');
    this.addColumn('parts', 'up', 'REAL NOT NULL DEFAULT 0');
    this.addColumn('parts', 'down', 'REAL NOT NULL DEFAULT 0');
  }

  private addColumn(table: string, column: string, type: string) {
    const columns = this.db.getAllSync<{ name: string }>(`PRAGMA table_info(${table})`, []);
    if (columns.some(({ name }) => name === column)) return;
    this.db.execSync(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }

  start(workout: Pick<Workout, 'event_id' | 'user_id' | 'squad_id' | 'activity_type' | 'started_at'>) {
    this.db.runSync(
      `INSERT INTO workouts (event_id, user_id, squad_id, activity_type, started_at, status)
       VALUES (?, ?, ?, ?, ?, 'recording')`,
      [workout.event_id, workout.user_id, workout.squad_id, workout.activity_type, workout.started_at],
    );
  }

  current(): Workout | null {
    return this.select(`status = 'recording'`)[0] ?? null;
  }

  /** Add GPS points to the workout in progress; late ones after it ends are ignored. */
  addPoints(positions: { longitude: number; latitude: number; timestamp: number }[]) {
    const workout = this.current();
    if (!workout) return;
    this.db.withTransactionSync(() => {
      const breaks = this.breaks(workout.event_id);
      let last = this.points(workout.event_id, { onlyLast: true })[0]?.[2] ?? -1;
      for (const { longitude, latitude, timestamp } of positions) {
        if (breaks.some((b) => timestamp > b.paused_at && timestamp < (b.resumed_at ?? Infinity))) {
          continue;
        }
        const seconds = tenths(activeSeconds(workout, breaks, timestamp));
        // A point at the very moment of a pause would count as recorded before it.
        const resumed = breaks.some(
          (b) => b.resumed_at !== null && timestamp >= b.resumed_at &&
            seconds <= tenths(activeSeconds(workout, breaks, b.paused_at)),
        );
        if (resumed) continue;
        // Android may first deliver a position from before the start, or repeat one.
        if (seconds < 0 || seconds <= last || seconds > MAX_DURATION_SECONDS) continue;
        this.db.runSync(
          'INSERT INTO points (event_id, longitude, latitude, seconds) VALUES (?, ?, ?, ?)',
          [workout.event_id, round6(longitude), round6(latitude), seconds],
        );
        last = seconds;
      }
    });
  }

  /** Stop the clock. Does nothing if the workout is paused already. */
  pause(eventId: string, now: number) {
    if (this.isPaused(eventId)) return;
    this.db.runSync('INSERT INTO pauses (event_id, paused_at) VALUES (?, ?)', [eventId, now]);
  }

  resume(eventId: string, now: number) {
    this.db.runSync(
      'UPDATE pauses SET resumed_at = MAX(paused_at, ?) WHERE event_id = ? AND resumed_at IS NULL',
      [now, eventId],
    );
  }

  isPaused(eventId: string): boolean {
    return this.breaks(eventId).at(-1)?.resumed_at === null;
  }

  /** Seconds since the start, without the time spent in pauses. */
  elapsed(workout: Workout, now: number): number {
    return activeSeconds(workout, this.breaks(workout.event_id), now);
  }

  /** When the user paused, in the same seconds as the points of the route. */
  pauses(workout: Workout): number[] {
    const breaks = this.breaks(workout.event_id);
    const times = breaks.map((b) => tenths(activeSeconds(workout, breaks, b.paused_at)));
    return [...new Set(times)];
  }

  private breaks(eventId: string): Break[] {
    return this.db.getAllSync<Break>(
      'SELECT paused_at, resumed_at FROM pauses WHERE event_id = ? ORDER BY id',
      [eventId],
    );
  }

  /** Add or, with a negative number, take away floors of the stair climb in progress. */
  addFloors(eventId: string, floors: number) {
    this.db.runSync(
      `UPDATE workouts SET floors_climbed = MAX(0, COALESCE(floors_climbed, 0) + ?)
       WHERE event_id = ? AND status = 'recording'`,
      [floors, eventId],
    );
  }

  /** Save what the climb tracker found in the workout in progress. */
  addClimb(eventId: string, { isNew, kind, points }: ClimbUpdate) {
    const workout = this.current();
    if (workout?.event_id !== eventId) return;
    this.db.withTransactionSync(() => {
      if (isNew) {
        this.db.runSync('INSERT INTO climbs (event_id, kind) VALUES (?, ?)', [eventId, kind]);
      }
      const [climb] = this.db.getAllSync<{ id: number }>(
        'SELECT id FROM climbs WHERE event_id = ? ORDER BY id DESC LIMIT 1',
        [eventId],
      );
      if (!climb) return;
      this.db.runSync('UPDATE climbs SET kind = ? WHERE id = ?', [kind, climb.id]);
      const breaks = this.breaks(eventId);
      for (const { height, time } of points) {
        const seconds = Math.max(0, tenths(activeSeconds(workout, breaks, time)));
        this.db.runSync(
          'INSERT INTO climb_points (climb_id, seconds, height) VALUES (?, ?, ?)',
          [climb.id, seconds, Math.round(height * 100) / 100],
        );
      }
    });
  }

  /** Stairs and lifts in the order of the workout. */
  climbs(eventId: string): Climb[] {
    const rows = this.db.getAllSync<{ id: number; kind: ClimbKind; seconds: number; height: number }>(
      `SELECT climbs.id, kind, seconds, height
       FROM climbs JOIN climb_points ON climb_id = climbs.id
       WHERE event_id = ? ORDER BY climbs.id, climb_points.id`,
      [eventId],
    );
    const climbs = new Map<number, Climb & { start: number }>();
    for (const { id, kind, seconds, height } of rows) {
      const climb = climbs.get(id) ?? { kind, start: height, points: [] };
      climbs.set(id, climb);
      climb.points.push([seconds, height - climb.start]);
    }
    return [...climbs.values()].map(({ kind, points }) => ({ kind, points }));
  }

  /** Save what the phone noticed at a time, and return it with its place in the workout. */
  addMoment(eventId: string, moment: Omit<Moment, 'seconds'>, time: number): Moment | null {
    const workout = this.current();
    if (workout?.event_id !== eventId) return null;
    const seconds = tenths(activeSeconds(workout, this.breaks(eventId), time));
    if (seconds < 0) return null;
    const { cadence, shake, speed, height } = moment;
    const rounded = {
      seconds,
      cadence: cadence === null ? null : Math.round(cadence),
      shake: Math.round(shake * 100) / 100,
      speed: speed === null ? null : Math.round(speed * 100) / 100,
      height: height === null ? null : Math.round(height * 100) / 100,
    };
    this.db.runSync(
      `INSERT INTO motion (event_id, seconds, cadence, shake, speed, height)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [eventId, seconds, rounded.cadence, rounded.shake, rounded.speed, rounded.height],
    );
    return rounded;
  }

  moments(eventId: string): Moment[] {
    return this.db.getAllSync<Moment>(
      'SELECT seconds, cadence, shake, speed, height FROM motion WHERE event_id = ? ORDER BY id',
      [eventId],
    );
  }

  hasMotion(eventId: string): boolean {
    return this.db.getAllSync('SELECT 1 FROM motion WHERE event_id = ? LIMIT 1', [eventId]).length > 0;
  }

  /** Replace the activities within a workout. */
  saveParts(eventId: string, parts: MeasuredPart[]) {
    this.db.withTransactionSync(() => {
      this.replaceParts(eventId, parts);
      this.db.runSync(
        `DELETE FROM motion WHERE event_id NOT IN
           (SELECT event_id FROM workouts ORDER BY started_at DESC LIMIT ?)`,
        [WORKOUTS_WITH_MOTION],
      );
    });
  }

  private replaceParts(eventId: string, parts: MeasuredPart[]) {
    this.db.runSync('DELETE FROM parts WHERE event_id = ?', [eventId]);
    for (const { kind, from, to, metres, up, down } of parts) {
      this.db.runSync(
        `INSERT INTO parts (event_id, kind, from_seconds, to_seconds, metres, up, down)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [eventId, kind, from, to, metres, up, down],
      );
    }
  }

  parts(eventId: string): MeasuredPart[] {
    return this.db.getAllSync<MeasuredPart>(
      `SELECT kind, from_seconds AS "from", to_seconds AS "to", metres, up, down
       FROM parts WHERE event_id = ? ORDER BY id`,
      [eventId],
    );
  }

  points(eventId: string, { onlyLast = false } = {}): RoutePoint[] {
    return this.db
      .getAllSync<{ longitude: number; latitude: number; seconds: number }>(
        `SELECT longitude, latitude, seconds FROM points WHERE event_id = ?
         ORDER BY id ${onlyLast ? 'DESC LIMIT 1' : ''}`,
        [eventId],
      )
      .map(({ longitude, latitude, seconds }) => [longitude, latitude, seconds]);
  }

  finish(eventId: string, durationSeconds: number, distanceMeters: number) {
    const duration = Math.min(MAX_DURATION_SECONDS, Math.max(1, Math.round(durationSeconds)));
    this.db.runSync(
      `UPDATE workouts SET status = 'pending', duration_seconds = ?, distance_meters = ?
       WHERE event_id = ? AND status = 'recording'`,
      [duration, distanceMeters, eventId],
    );
  }

  discard(eventId: string) {
    this.db.withTransactionSync(() => {
      this.deleteRoute(eventId);
      this.db.runSync(
        'DELETE FROM climb_points WHERE climb_id IN (SELECT id FROM climbs WHERE event_id = ?)',
        [eventId],
      );
      this.db.runSync('DELETE FROM climbs WHERE event_id = ?', [eventId]);
      this.db.runSync('DELETE FROM motion WHERE event_id = ?', [eventId]);
      this.db.runSync('DELETE FROM parts WHERE event_id = ?', [eventId]);
      this.db.runSync('DELETE FROM workouts WHERE event_id = ?', [eventId]);
    });
  }

  pending(userId: string, limit: number): Workout[] {
    return this.select(`status = 'pending' AND user_id = ? ORDER BY started_at LIMIT ?`, [
      userId,
      limit,
    ]);
  }

  history(userId: string): Workout[] {
    return this.select(
      `status <> 'recording' AND user_id = ? ORDER BY started_at DESC LIMIT 100`,
      [userId],
    );
  }

  /** Add activities that the server has and this phone does not. */
  restore(userId: string, activities: ActivityRecord[]) {
    this.db.withTransactionSync(() => {
      for (const activity of activities) {
        // A workout already here may still be waiting for the server's answer.
        this.db.runSync(
          `INSERT OR IGNORE INTO workouts (event_id, user_id, squad_id, activity_type,
             started_at, duration_seconds, status, distance_meters, xp_earned, floors_climbed)
           VALUES (?, ?, ?, ?, ?, ?, 'synced', ?, ?, ?)`,
          [
            activity.event_id,
            userId,
            activity.squad_id,
            activity.parts ? 'MIXED' : activity.activity_type,
            Date.parse(activity.occurred_at) - activity.duration_seconds * 1000,
            activity.duration_seconds,
            activity.distance_meters,
            activity.xp_earned,
            activity.floors_climbed,
          ],
        );
        if (activity.parts && this.parts(activity.event_id).length === 0) {
          this.replaceParts(activity.event_id, activity.parts.map(fromServer));
        }
      }
    });
  }

  /** The server keeps the route from now on, so the phone's copy is deleted. */
  markSynced(eventId: string, distanceMeters: number | null, xp: number | null) {
    this.db.withTransactionSync(() => {
      this.db.runSync(
        `UPDATE workouts SET status = 'synced', distance_meters = ?, xp_earned = ?, detail = NULL
         WHERE event_id = ?`,
        [distanceMeters, xp, eventId],
      );
      this.deleteRoute(eventId);
    });
  }

  private deleteRoute(eventId: string) {
    this.db.runSync('DELETE FROM points WHERE event_id = ?', [eventId]);
    this.db.runSync('DELETE FROM pauses WHERE event_id = ?', [eventId]);
  }

  markRejected(eventId: string, detail: string | null) {
    this.db.runSync(`UPDATE workouts SET status = 'rejected', detail = ? WHERE event_id = ?`, [
      detail,
      eventId,
    ]);
  }

  retry(eventId: string) {
    this.db.runSync(
      `UPDATE workouts SET status = 'pending', detail = NULL
       WHERE event_id = ? AND status = 'rejected'`,
      [eventId],
    );
  }

  getSetting<T>(key: string): T | null {
    const [row] = this.db.getAllSync<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?',
      [key],
    );
    return row ? JSON.parse(row.value) : null;
  }

  setSetting(key: string, value: unknown) {
    this.db.runSync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
      key,
      JSON.stringify(value),
    ]);
  }

  private select(where: string, params: (string | number)[] = []): Workout[] {
    return this.db.getAllSync<Workout>(`SELECT * FROM workouts WHERE ${where}`, params);
  }
}

const fromServer = (part: ServerPart): MeasuredPart => ({
  kind: part.kind,
  from: part.start,
  to: part.end,
  metres: part.distance_meters,
  up: part.climbed_meters,
  down: part.descended_meters,
});

function activeSeconds({ started_at }: Workout, breaks: Break[], now: number): number {
  const paused = breaks.reduce(
    (total, b) => total + Math.max(0, Math.min(now, b.resumed_at ?? now) - b.paused_at),
    0,
  );
  return (now - started_at - paused) / 1000;
}

const tenths = (seconds: number) => Math.round(seconds * 10) / 10;

/** Six decimals are about 10 cm. */
const round6 = (degrees: number) => Math.round(degrees * 1e6) / 1e6;
