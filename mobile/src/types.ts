export const ACTIVITY_TYPES = ['RUN', 'WALK', 'CYCLING', 'HIIT', 'STAIRS'] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const ACTIVITY_LABELS: Record<ActivityType, string> = {
  RUN: 'Run',
  WALK: 'Walk',
  CYCLING: 'Cycle',
  HIIT: 'HIIT',
  STAIRS: 'Stairs',
};

/** HIIT earns XP by time and stairs by floor, so neither is recorded with GPS. */
export const usesGps = (type: ActivityType) => type !== 'HIIT' && type !== 'STAIRS';

/** Whether stairs and lifts are looked for. Nobody cycles on them, and HIIT stays in one place. */
export const recordsClimbs = (type: ActivityType) =>
  type === 'RUN' || type === 'WALK' || type === 'STAIRS';

/** Longitude, latitude, seconds since the start: the order the API expects. */
export type RoutePoint = [longitude: number, latitude: number, seconds: number];

export interface User {
  id: string;
  email: string;
  display_name: string;
}

export interface Squad {
  id: string;
  name: string;
  invite_code: string;
}
