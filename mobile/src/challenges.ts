import type { Challenge, GoalType } from './api/fitpulse';

export const GOALS: Record<GoalType, { label: string; unit: string; scale: number }> = {
  DISTANCE: { label: 'Distance', unit: 'km', scale: 1000 },
  XP: { label: 'XP', unit: 'XP', scale: 1 },
  ACTIVITIES: { label: 'Workouts', unit: 'workouts', scale: 1 },
};

/** Whole days from the start of today, in the phone's time zone. */
export function periodOfDays(days: number, now = new Date()): { starts_at: string; ends_at: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Not a multiple of 24 hours when the clocks change.
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return { starts_at: start.toISOString(), ends_at: end.toISOString() };
}

/** The number typed by the user, or null if it cannot be a target. */
export function parseTarget(text: string, goal: GoalType): number | null {
  const value = Number(text.trim().replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  if (goal !== 'DISTANCE' && !Number.isInteger(value)) return null;
  return value * GOALS[goal].scale;
}

export function progressLabel({ goal_type, progress, target }: Challenge): string {
  const { unit, scale } = GOALS[goal_type];
  // Round down, so that a goal never looks reached before it is.
  const done = Math.floor((progress / scale) * 10) / 10;
  return `${done} of ${target / scale} ${unit}`;
}

export function statusLabel(challenge: Challenge, now = Date.now()): string {
  if (challenge.completed_at) return 'Completed';
  const hours = (Date.parse(challenge.ends_at) - now) / 3_600_000;
  if (hours <= 0) return 'Ended';
  if (Date.parse(challenge.starts_at) > now) return 'Not started';
  const days = Math.ceil(hours / 24);
  return days === 1 ? 'Last day' : `${days} days left`;
}
