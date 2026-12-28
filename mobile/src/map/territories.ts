import type { Territory } from '../api/fitpulse';

type Point = [longitude: number, latitude: number];

/** Outlines of the areas, and the borders where each side's land ends. */
export function territoryShapes(territories: Territory[], squadId: string) {
  const areas = territories.map(({ boundary, squad_id }) => ({
    ring: boundary,
    mine: squad_id === squadId,
  }));
  return { areas, borders: [...borders(areas, false), ...borders(areas, true)] };
}

/** An edge that two areas of the same side share is not a border. */
function borders(areas: { ring: Point[]; mine: boolean }[], mine: boolean) {
  const edges = new Map<string, Point[] | null>();
  for (const { ring } of areas.filter((area) => area.mine === mine)) {
    for (let i = 1; i < ring.length; i++) {
      const edge = [ring[i - 1], ring[i]];
      const key = edge.map(String).sort().join(' ');
      edges.set(key, edges.has(key) ? null : edge);
    }
  }
  return [...edges.values()].filter((edge) => edge !== null).map((line) => ({ line, mine }));
}

/** The area that contains a point, if anyone holds it. */
export const territoryAt = (territories: Territory[], point: Point): Territory | undefined =>
  territories.find(({ boundary }) => contains(boundary, point));

function contains(ring: Point[], [x, y]: Point): boolean {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [[ax, ay], [bx, by]] = [ring[i - 1], ring[i]];
    if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) inside = !inside;
  }
  return inside;
}
