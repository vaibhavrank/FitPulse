/**
 * Stairs and lift shafts as shapes to raise from the ground, as JavaScript for the map
 * page. It needs PATH_SCRIPT. A tower stands at a place and is turned by an angle in degrees. Everything is in metres and larger than in reality,
 * apart from the heights.
 */
export const TOWER_SCRIPT = `
  const FLOOR = 3;
  const STEP = 0.25;
  /** Floors above and below the user that are drawn. */
  const FLOORS_DRAWN = 8;
  const STAIRS = { left: -7, right: -2, lane: 1.3, half: 1.2 };
  const SHAFT = { x: 3, half: 2.3 };

  /** A point that is so many metres to the right of and ahead of a place. */
  function beside(place, angle, right, ahead) {
    const turned = (angle * Math.PI) / 180;
    const east = right * Math.cos(turned) + ahead * Math.sin(turned);
    const north = ahead * Math.cos(turned) - right * Math.sin(turned);
    return [place[0] + east / metresEast(place[1]), place[1] + north / METRES];
  }
  /** Where someone on a climb is, in metres to the right and ahead. */
  function spotOn(kind, level) {
    if (kind === 'lift') return [SHAFT.x, 0];
    const part = (((level % FLOOR) + FLOOR) % FLOOR) / FLOOR;
    const length = STAIRS.right - STAIRS.left;
    // Two flights a floor, there and back.
    return part < 0.5
      ? [STAIRS.left + length * part * 2, -STAIRS.lane]
      : [STAIRS.right - length * (part * 2 - 1), STAIRS.lane];
  }
  function box(place, angle, [left, right, near, far], base, top, properties) {
    const ring = [[left, near], [right, near], [right, far], [left, far], [left, near]]
      .map(([x, y]) => beside(place, angle, x, y));
    return feature('Polygon', [ring], { base, top, ...properties });
  }

  const rangeOf = (levels) => {
    const heights = levels.map((entry) => entry[1]);
    return [Math.min(...heights), Math.max(...heights)];
  };

  /** Stairs between two heights, near the height of the user. */
  function stairs(place, angle, [low, high], level) {
    const steps = [];
    const first = Math.floor(Math.max(low, level - FLOORS_DRAWN * FLOOR) / STEP);
    const last = Math.ceil(Math.min(high, level + FLOORS_DRAWN * FLOOR) / STEP);
    const width = (STAIRS.right - STAIRS.left) / (FLOOR / 2 / STEP);
    for (let i = first; i < last; i++) {
      const [x, y] = spotOn('stairs', (i + 0.5) * STEP);
      steps.push(box(
        place, angle,
        [x - width / 2, x + width / 2, y - STAIRS.half, y + STAIRS.half],
        Math.max(0, (i - 0.6) * STEP), (i + 1) * STEP,
        { part: 'step', flight: Math.floor((i * STEP) / (FLOOR / 2)) % 2 },
      ));
    }
    return steps;
  }
  /** Glass shaft with a frame at each floor. */
  function shaft(place, angle, [low, high]) {
    const { x, half } = SHAFT;
    const top = high + FLOOR;
    const all = [x - half, x + half, -half, half];
    const shapes = [box(place, angle, all, low, top, { part: 'glass' })];
    for (const side of [-half, half]) {
      for (const end of [-half, half]) {
        shapes.push(box(place, angle,
          [x + side - 0.15, x + side + 0.15, end - 0.15, end + 0.15], low, top, { part: 'frame' }));
      }
    }
    for (let height = low; height <= top + 0.1; height += FLOOR) {
      for (const side of [-half, half]) {
        shapes.push(
          box(place, angle, [x - half, x + half, side - 0.12, side + 0.12], height, height + 0.2, { part: 'frame' }),
          box(place, angle, [x + side - 0.12, x + side + 0.12, -half, half], height, height + 0.2, { part: 'frame' }),
        );
      }
    }
    return shapes;
  }
  function cabin(place, angle, level) {
    const half = SHAFT.half - 0.4;
    return box(place, angle, [SHAFT.x - half, SHAFT.x + half, -half, half], level, level + 2.4, {});
  }

  /** Height at a time, from [seconds, metres] in order of time. */
  function levelAt(levels, time, otherwise) {
    if (levels.length === 0 || time <= levels[0][0]) return otherwise;
    const i = lastUpTo(levels.map((entry) => entry[0]), time);
    if (i === levels.length - 1) return levels[i][1];
    const [from, to] = [levels[i], levels[i + 1]];
    return from[1] + ((to[1] - from[1]) * (time - from[0])) / (to[0] - from[0]);
  }
  /** Where a point in the air covers the ground, seen from the camera. */
  function groundBehind(point, height, camera, cameraHeight) {
    const part = height / Math.max(1, cameraHeight - height);
    return [
      point[0] + (point[0] - camera[0]) * part,
      point[1] + (point[1] - camera[1]) * part,
    ];
  }
`;
