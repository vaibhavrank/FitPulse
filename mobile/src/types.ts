/**
 * MIXED holds any activities, which the app tells apart by itself. The server knows such a
 * workout by its parts. Workouts from before that have one of the other types.
 */
export type ActivityType = 'MIXED' | 'RUN' | 'WALK' | 'CYCLING' | 'HIIT' | 'STAIRS';

export const ACTIVITY_LABELS: Record<ActivityType, string> = {
  MIXED: 'Activity',
  RUN: 'Run',
  WALK: 'Walk',
  CYCLING: 'Cycle',
  HIIT: 'HIIT',
  STAIRS: 'Stairs',
};

/** HIIT earns XP by time and stairs by floor, so neither is recorded with GPS. */
export const usesGps = (type: ActivityType) => type !== 'HIIT' && type !== 'STAIRS';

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
