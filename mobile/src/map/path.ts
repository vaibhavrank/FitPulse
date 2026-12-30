/**
 * Geometry of a route, as JavaScript for the map page. A route is a list of
 * [longitude, latitude, seconds]. A 1 as fourth value marks the first point after a
 * pause; the way to it is neither drawn nor counted. Distances are in metres.
 */
export const PATH_SCRIPT = `
  const METRES = 111320;
  const metresEast = (latitude) => METRES * Math.cos((latitude * Math.PI) / 180);
  const mix = (a, b, part) => a.map((value, axis) => value + (b[axis] - value) * part);
  function apart(a, b) {
    return Math.hypot((b[0] - a[0]) * metresEast(a[1]), (b[1] - a[1]) * METRES);
  }
  /** Degrees clockwise from north. */
  function direction(a, b) {
    return (Math.atan2((b[0] - a[0]) * metresEast(a[1]), (b[1] - a[1]) * METRES) * 180) / Math.PI;
  }
  /** The smallest turn from one direction to another, from -180 to 180. */
  const turn = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;

  /** Evens out the small sideways errors of GPS. Only for drawing. */
  const steady = (path) => path.map((point, i) => {
    if (i === 0 || i === path.length - 1 || point[3] || path[i + 1][3]) return point;
    const middle = mix(path[i - 1].slice(0, 2), path[i + 1], 0.5);
    return [...mix(point.slice(0, 2), middle, 0.5), point[2]];
  });

  /** Distance from the start to each point. */
  function measure(path) {
    let total = 0;
    return path.map((point, i) => (total += i && !point[3] ? apart(path[i - 1], point) : 0));
  }
  /** Index of the last value that is not above the limit, in an ascending list. */
  function lastUpTo(values, limit) {
    let low = 0;
    let high = values.length - 1;
    while (low < high) {
      const half = Math.ceil((low + high) / 2);
      if (values[half] <= limit) low = half;
      else high = half - 1;
    }
    return low;
  }
  /** Where the route was at a time, as a distance from the start. */
  function distanceAt(path, along, time) {
    const i = lastUpTo(path.map((point) => point[2]), time);
    if (i === path.length - 1) return along[i];
    const part = (time - path[i][2]) / (path[i + 1][2] - path[i][2]);
    return along[i] + (along[i + 1] - along[i]) * Math.max(0, part);
  }
  /** When the route was at a distance; the last moment if it stood still there. */
  function timeAt(path, along, distance) {
    const i = lastUpTo(along, distance);
    if (i === path.length - 1) return path[i][2];
    const part = Math.max(0, distance - along[i]) / (along[i + 1] - along[i]);
    return path[i][2] + (path[i + 1][2] - path[i][2]) * part;
  }
  function pointAt(path, along, distance) {
    const i = lastUpTo(along, distance);
    if (i === path.length - 1) return path[i].slice(0, 2);
    const part = Math.max(0, distance - along[i]) / (along[i + 1] - along[i]);
    return mix(path[i].slice(0, 2), path[i + 1].slice(0, 2), part);
  }
  /** The part of the route between two distances, as one line for each stretch without a pause. */
  function between(path, along, from, to) {
    if (to <= from) return [];
    const lines = [[pointAt(path, along, from)]];
    path.forEach((point, i) => {
      if (along[i] <= from || along[i] >= to) return;
      if (point[3]) lines.push([]);
      lines[lines.length - 1].push(point.slice(0, 2));
    });
    // Where a pause began and where it ended are at the same distance; this is where it began.
    const end = along.indexOf(to);
    lines[lines.length - 1].push(end < 0 ? pointAt(path, along, to) : path[end].slice(0, 2));
    return lines;
  }

  /**
   * Cuts a stretch of the route, given as two distances, where the activity changes. Between
   * two activities, and without any, there is no colour.
   */
  function inColors(path, along, parts, from, to) {
    const cuts = [];
    let at = from;
    for (const part of parts) {
      const start = Math.max(at, Math.min(to, distanceAt(path, along, part.from)));
      const end = Math.max(start, Math.min(to, distanceAt(path, along, part.to)));
      if (start > at) cuts.push({ from: at, to: start });
      if (end > start) cuts.push({ from: start, to: end, color: part.color });
      at = end;
    }
    if (to > at) cuts.push({ from: at, to });
    return cuts;
  }

  /**
   * How far a replay is at each point, in seconds of the workout. Long stops are cut short,
   * because nothing moves then. Each climb, as [from, to] in seconds, gets enough time to be
   * seen, and so does each other part of the workout.
   */
  function replayClock(path, climbs = [], parts = []) {
    const climbOf = (i) => climbs.findIndex(([from, to]) => path[i][2] > from && path[i][2] <= to);
    const steps = path.map((point, i) => (i && !point[3] ? point[2] - path[i - 1][2] : 0));
    const usual = steps.filter((step) => step > 0).sort((a, b) => a - b);
    const longest = Math.max(10, 4 * (usual[Math.floor(usual.length / 2)] || 0));
    const cut = steps.map((step, i) => (climbOf(i) < 0 ? Math.min(step, longest) : step));
    const whole = cut.reduce((sum, step) => sum + step, 0);
    const least = whole * Math.min(0.15, 0.6 / climbs.length);
    const leastPart = whole * Math.min(0.08, 0.4 / parts.length);
    // Each point belongs to the last part that has begun.
    const partOf = path.map((point) => parts.findLastIndex(([from]) => from < point[2]));
    const own = parts.map((part, k) =>
      cut.reduce((sum, step, i) => sum + (partOf[i] === k && climbOf(i) < 0 ? step : 0), 0));
    let total = 0;
    return cut.map((step, i) => {
      const climb = climbs[climbOf(i)];
      const slower = climb
        ? least / (climb[1] - climb[0])
        : partOf[i] >= 0 ? leastPart / own[partOf[i]] : 1;
      return (total += step * (step > 0 ? Math.max(1, slower) : 1));
    });
  }
  /** The part of a replay, from 0 to 1, at which a time in the workout is shown. */
  function replayPart(path, clock, time) {
    const all = clock[clock.length - 1];
    if (!all || time <= path[0][2]) return 0;
    const i = lastUpTo(path.map((point) => point[2]), time);
    if (i === path.length - 1) return 1;
    const share = (time - path[i][2]) / (path[i + 1][2] - path[i][2]);
    return (clock[i] + (clock[i + 1] - clock[i]) * share) / all;
  }
  /** Time in the workout when a part of the replay, from 0 to 1, has been shown. */
  function replayTime(path, clock, part) {
    const value = part * clock[clock.length - 1];
    const i = lastUpTo(clock, value);
    if (i === path.length - 1) return path[i][2];
    const share = (value - clock[i]) / (clock[i + 1] - clock[i]);
    return path[i][2] + (path[i + 1][2] - path[i][2]) * share;
  }
  /** One flat strip for each piece of a line, to be raised from the ground. */
  function strips(line, width) {
    return line.slice(1).flatMap((end, i) => {
      const start = line[i];
      const length = apart(start, end);
      if (length < 0.05) return [];
      const east = metresEast(start[1]);
      const x = ((end[0] - start[0]) * east) / length;
      const y = ((end[1] - start[1]) * METRES) / length;
      const half = width / 2;
      const corner = ([lon, lat], ahead, aside) => [
        lon + (x * ahead - y * aside) / east,
        lat + (y * ahead + x * aside) / METRES,
      ];
      // A little longer at both ends, so that there is no gap in bends.
      const ring = [
        corner(start, -half / 2, half), corner(end, half / 2, half),
        corner(end, half / 2, -half), corner(start, -half / 2, -half),
      ];
      return [{ ring: [...ring, ring[0]], length }];
    });
  }
`;
