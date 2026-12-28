import type { Middle } from './floorCounts';

/** Metres. The map data uses the same height when it knows only the number of floors. */
export const FLOOR_HEIGHT = 3.66;

/** More than any building has. */
export const MOST_FLOORS = 200;

/** Height that the map data gives to a building when it knows nothing about it. */
const UNKNOWN_HEIGHT = 5;

/** Building the user picked on the map. */
export interface Building {
  longitude: number;
  latitude: number;
  /** Metres, from the map data. */
  height: number;
  /** Middle of its outline, which tells buildings apart. */
  middle: Middle;
}

/** Floor that the user set. It stays on this phone and is never sent. */
export interface MyFloor {
  building: Building;
  floor: number;
  set_at: number;
}

/** 0 is the ground floor, as in India and Europe. */
export function floorName(floor: number): string {
  if (floor === 0) return 'ground floor';
  const tens = floor % 100;
  const suffix = tens > 10 && tens < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][floor % 10] ?? 'th');
  return `${floor}${suffix} floor`;
}

/** Where to start when asking for the number of floors. Only a guess, so the user confirms it. */
export const likelyFloors = ({ height }: Building): number =>
  height > UNKNOWN_HEIGHT ? Math.max(1, Math.round(height / FLOOR_HEIGHT)) : 5;
