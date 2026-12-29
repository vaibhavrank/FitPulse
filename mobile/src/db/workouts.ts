import type { ActivityRecord } from '../api/fitpulse';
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

/** The server accepts workouts of up to 24 hours. */
const MAX_DURATION_SECONDS = 24 * 60 * 60;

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
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    // Phones that had the app before stair climbs have a table without this column.
    const columns = db.getAllSync<{ name: string }>('PRAGMA table_info(workouts)', []);
    if (!columns.some(({ name }) => name === 'floors_climbed')) {
      db.execSync('ALTER TABLE workouts ADD COLUMN floors_climbed INTEGER');
    }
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
      let last = this.points(workout.event_id, { onlyLast: true })[0]?.[2] ?? -1;
      for (const { longitude, latitude, timestamp } of positions) {
        const seconds = Math.round((timestamp - workout.started_at) / 100) / 10;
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

  /** Add or, with a negative number, take away floors of the stair climb in progress. */
  addFloors(eventId: string, floors: number) {
    this.db.runSync(
      `UPDATE workouts SET floors_climbed = MAX(0, COALESCE(floors_climbed, 0) + ?)
       WHERE event_id = ? AND status = 'recording'`,
      [floors, eventId],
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
      this.db.runSync('DELETE FROM points WHERE event_id = ?', [eventId]);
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
            activity.activity_type,
            Date.parse(activity.occurred_at) - activity.duration_seconds * 1000,
            activity.duration_seconds,
            activity.distance_meters,
            activity.xp_earned,
            activity.floors_climbed,
          ],
        );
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
      this.db.runSync('DELETE FROM points WHERE event_id = ?', [eventId]);
    });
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

/** Six decimals are about 10 cm. */
const round6 = (degrees: number) => Math.round(degrees * 1e6) / 1e6;
