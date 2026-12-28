/** Metres. The map data uses the same height when it knows only the number of floors. */
export const FLOOR_HEIGHT = 3.66;

/** Floors offered when the map does not know how tall a building is. */
const DEFAULT_TOP_FLOOR = 30;

/** Building the user picked on the map. */
export interface Building {
  longitude: number;
  latitude: number;
  /** Metres, from the map data. */
  height: number;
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

export function floorChoices({ height }: Building): number[] {
  const top = Math.max(DEFAULT_TOP_FLOOR, Math.round(height / FLOOR_HEIGHT) - 1);
  return Array.from({ length: top + 1 }, (_, floor) => floor);
}
