import * as Location from 'expo-location';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { workouts } from '../db';
import { type Part, PART_COLORS, PART_LABELS } from '../detect/parts';
import type { Climb } from '../height/climbs';
import { toScene } from '../height/scene';
import { colors } from '../theme';
import type { RoutePoint } from '../types';
import { LocateButton, ViewSwitch } from './MapControls';
import { MapPage } from './MapPage';
import { PATH_SCRIPT } from './path';
import { BUILDINGS_3D } from './style';
import { TOWER_SCRIPT } from './towers';

const VIEW_SETTING = 'workout_in_3d';

export const ROUTE_SETUP = `
  ${PATH_SCRIPT}
  ${TOWER_SCRIPT}
  const FOLLOW = { zoom: 17.6, pitch: 60 };
  /** Close enough to see single steps. */
  const CLIMB_ZOOM = 19.8;
  /** Towers are seen from a corner, which shows how the stairs rise. */
  const CORNER = -32;
  /** Metres of the path behind the user that stand up from the ground in 3D. */
  const RAISED = 400;
  /** Metres and milliseconds of each light that runs along the path. */
  const LIGHT = { reach: 160, length: 22, time: 2200 };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 'past' changes at each GPS point and 'now' in every frame, so 'now' stays small.
  for (const id of ['past', 'now', 'towers', 'cabin']) {
    map.addSource(id, { type: 'geojson', data: collection([]) });
  }
  const line = (id, source, kind, paint) => map.addLayer({
    id, type: 'line', source, filter: ['==', ['get', 'kind'], kind],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint,
  }, '${BUILDINGS_3D}');
  for (const source of ['past', 'now']) {
    line(source + '-glow', source, 'line',
      { 'line-color': ['coalesce', ['get', 'color'], '${colors.trail}'], 'line-width': 16, 'line-blur': 12, 'line-opacity': 0.45 });
  }
  for (const source of ['past', 'now']) {
    line(source + '-line', source, 'line',
      { 'line-color': ['coalesce', ['get', 'color'], '${colors.primary}'], 'line-width': 6 });
  }
  line('light', 'now', 'light', { 'line-color': '#CCFBF1', 'line-width': 4, 'line-blur': 1 });
  const raise = (id, source, kind, color, opacity) => map.addLayer({
    id, type: 'fill-extrusion', source, filter: ['==', ['get', 'kind'], kind],
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': color, 'fill-extrusion-opacity': opacity,
      'fill-extrusion-base': ['coalesce', ['get', 'base'], 0],
      'fill-extrusion-height': ['get', 'top'],
    },
  });
  raise('past-wall', 'past', 'wall', ['coalesce', ['get', 'color'], '${colors.trail}'], 0.7);
  raise('now-wall', 'now', 'wall', ['coalesce', ['get', 'color'], '${colors.trail}'], 0.7);
  raise('light-wall', 'now', 'light-wall', '#F0FDFA', 0.9);
  // Towers are drawn before the buildings, which would hide them otherwise.
  const tower = (id, source, filter, color, opacity) => map.addLayer({
    id, type: 'fill-extrusion', source, ...(filter && { filter: ['==', ['get', 'part'], filter] }),
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': color, 'fill-extrusion-opacity': opacity,
      'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-height': ['get', 'top'],
    },
  }, '${BUILDINGS_3D}');
  tower('steps', 'towers', 'step',
    ['match', ['get', 'flight'], 0, '${PART_COLORS.stairs}', '#D8B4FE'], 1);
  tower('frames', 'towers', 'frame', '#64748B', 1);
  tower('cabins', 'cabin', null, '${PART_COLORS.lift}', 0.9);
  tower('glass', 'towers', 'glass', '#BFDBFE', 0.3);
  // The path matters more than the buildings around it, and most of all inside one.
  const fadeBuildings = (opacity) =>
    map.setPaintProperty('${BUILDINGS_3D}', 'fill-extrusion-opacity', opacity);
  fadeBuildings(0.5);
  // Allows the camera to go up with the user.
  map.setCenterClampedToGround(false);

  const style = document.createElement('style');
  style.textContent =
    '.me{width:52px;height:52px;pointer-events:none}.me svg{position:absolute;inset:0}' +
    '.me i{position:absolute;inset:0;border-radius:50%;background:${colors.trail};opacity:0}' +
    '.moving i{animation:pulse 2.2s ease-out infinite}' +
    '.burst i{animation:pulse .8s ease-out 4;background:${colors.you}}' +
    '@keyframes pulse{from{transform:scale(.4);opacity:.6}to{transform:scale(2);opacity:0}}' +
    '.km{padding:7px 14px;border-radius:16px;background:${colors.you};color:#fff;' +
    'font-weight:700;font-size:17px;pointer-events:none}' +
    '.flag{padding:3px 9px;border:2px solid #fff;border-radius:12px;color:#fff;font-weight:600;' +
    'font-size:12px;white-space:nowrap;pointer-events:none;box-shadow:0 1px 5px rgba(15,23,42,.35)}' +
    '.flag{z-index:2}.flag.small{z-index:1}.me,.floor{z-index:3}' +
    '.flag.small{width:12px;height:12px;padding:0;font-size:0}.flag.hidden{visibility:hidden}' +
    '.floor{padding:6px 12px;border-radius:14px;background:${colors.text};color:#fff;' +
    'font-weight:600;font-size:15px;white-space:nowrap;pointer-events:none}';
  document.head.append(style);
  const arrow = document.createElement('div');
  // The lower arrow is a shadow, which makes the upper one float.
  const shape = 'M26 7 L41 43 L26 35 L11 43 Z';
  arrow.className = 'me';
  arrow.innerHTML = '<i></i><svg viewBox="0 0 52 52">' +
    '<path d="' + shape + '" transform="translate(0 5)" fill="#0F172A" opacity=".3"/>' +
    '<path d="' + shape + '" fill="${colors.primary}" stroke="#fff" stroke-width="3" ' +
    'stroke-linejoin="round"/><path d="M26 7 L41 43 L26 35 Z" fill="#fff" opacity=".22"/></svg>';
  const pointer = new maplibregl.Marker({
    element: arrow, rotationAlignment: 'map', pitchAlignment: 'map',
  });

  const floorSign = document.createElement('div');
  floorSign.className = 'floor';
  const sign = new maplibregl.Marker({ element: floorSign, anchor: 'bottom', offset: [0, -34] });

  let path = [];
  let along = [];
  /** Time on the route, in seconds, that the arrow has reached. */
  let shown = 0;
  let glide = null;
  let heading = null;
  let lastPoint = -Infinity;
  /** How much of the path is in 'past'. */
  let drawn = -1;

  /**
   * The replay that is open: 'at' and 'length' in seconds of watching, and 'clock' from
   * replayClock. 'zoom' is further out for long routes, so that the ground does not rush by.
   */
  let replay = null;
  /** Stairs and lifts, with the 'angle' of their tower and the direction of 'view'. */
  let climbs = [];
  /** Activities, each with 'from' and 'to' in seconds, 'label' and 'color'. */
  let parts = [];
  const partAt = (time) => parts.findLast(({ from, to }) => from <= time && time <= to);
  /** Height where the workout began. */
  let startLevel = 0;
  /** Height at each known time, over all climbs. */
  let levels = [];
  /** The climb that the arrow is on. */
  let climb = null;
  /** Metres that the arrow is to the right of and ahead of its place on the route. */
  let aside = [0, 0];
  let towersDrawn = '';
  /** Makes the raised path as large on the screen as it is close up. */
  let scale = 1;

  let in3d = false;
  let following = true;
  let placed = false;
  /** Moving the camera would end a gesture before the map notices it. */
  let touched = false;
  map.getCanvasContainer().addEventListener('pointerdown', () => { touched = true; });
  for (const end of ['pointerup', 'pointercancel']) {
    window.addEventListener(end, () => { touched = false; wake(); });
  }

  /** The raised path ends just behind the arrow, so that it never hides it. */
  const GAP = 6;
  const heightAt = (behind) => scale * (1 + 8 * Math.max(0, 1 - behind / (RAISED * scale)));
  /** Strips of a part of the path, higher towards the user. */
  function wall(from, to, head, kind, extra) {
    let at = from;
    return between(path, along, Math.max(0, from), Math.max(0, to))
      .flatMap((part) => strips(part, 3.5 * scale))
      .map(({ ring, length }) => {
        at += length;
        const time = timeAt(path, along, Math.max(0, at));
        const base = levelAt(levels, time, startLevel);
        const top = base + heightAt(head - at) + extra;
        return feature('Polygon', [ring], { kind, base, top, color: partAt(time)?.color });
      });
  }

  /** Lines along a part of the path, each in the colour of its activity. */
  const lines = (from, to, kind) =>
    inColors(path, along, parts, from, to).flatMap(({ from: start, to: end, color }) =>
      between(path, along, start, end).map((part) => feature('LineString', part, { kind, color })));

  /** Height of the user above the lowest place of the workout. */
  const levelNow = () => levelAt(levels, shown, startLevel);

  /** Where the arrow is on the ground and in the air. */
  let position = null;
  function placeArrow() {
    if (!position) return;
    const { here, level } = position;
    const height = in3d ? level : 0;
    // Markers stand on a plane at the height of the map's center, so this one stands where
    // the user is seen on that plane.
    const plane = map.getCenterElevation();
    const seen = Math.abs(height - plane) < 0.01 ? here : groundBehind(
      here, height - plane, map.transform.getCameraLngLat().toArray(),
      map.transform.getCameraAltitude() - plane);
    pointer.setLngLat(seen).addTo(map);
    if (floorSign.textContent) sign.setLngLat(seen).addTo(map);
    else sign.remove();
  }
  map.on('move', placeArrow);

  /** Where each activity began, as a marker with its name. */
  let flags = [];
  function plantFlags() {
    for (const flag of flags) flag.marker.remove();
    flags = path.length === 0 ? [] : parts.filter((part) => part.flag).map(({ from, label, color, isClimb }) => {
      const element = document.createElement('div');
      element.className = 'flag hidden';
      element.style.background = color;
      element.textContent = label;
      const at = pointAt(path, along, distanceAt(path, along, from));
      const marker = new maplibregl.Marker({ element }).setLngLat(at).addTo(map);
      return { from, at, element, marker, isClimb, wide: 0 };
    });
    // The first ones get the room: climbs, which are hard to see from afar, then the latest.
    flags.reverse().sort((a, b) => b.isClimb - a.isClimb);
  }
  /** Shows the flags that the replay has passed, one above the other where they would overlap. */
  function placeFlags() {
    const plane = map.getCenterElevation();
    const me = map.project(pointer.getLngLat() ?? map.getCenter());
    // The arrow, and the sign above it.
    const taken = [[me.x - 24, me.x + 24, me.y - 24, me.y + 24]];
    if (floorSign.textContent) {
      const half = floorSign.offsetWidth / 2;
      taken.push([me.x - half, me.x + half, me.y - 66, me.y - 34]);
    }
    // Close to a climb, flags would hide the stairs. The arrow has a sign of its own.
    const isShown = (flag) => replay && !(climb && in3d) && flag.from <= shown;
    for (const flag of flags) {
      const classes = flag.element.classList;
      classes.toggle('hidden', !isShown(flag));
      if (!isShown(flag)) continue;
      const height = in3d ? levelAt(levels, flag.from, startLevel) : 0;
      const seen = Math.abs(height - plane) < 0.01 ? flag.at : groundBehind(
        flag.at, height - plane, map.transform.getCameraLngLat().toArray(),
        map.transform.getCameraAltitude() - plane);
      flag.marker.setLngLat(seen);
      const { x, y } = map.project(seen);
      flag.wide ||= classes.contains('small') ? 0 : flag.element.offsetWidth;
      const boxAt = (rise) =>
        [x - flag.wide / 2, x + flag.wide / 2, y - 12 - rise, y + 12 - rise];
      const isFree = (rise) => taken.every(([left, right, top, bottom]) => {
        const box = boxAt(rise);
        return box[0] > right || box[1] < left || box[2] > bottom || box[3] < top;
      });
      // While the camera follows, a pile of names would be in the way, so dots have to do.
      const rise = (showsAll() ? [0, 26, 52] : [0]).find(isFree);
      if (rise !== undefined) taken.push(boxAt(rise));
      classes.toggle('small', rise === undefined);
      flag.marker.setOffset([0, -(rise ?? 0)]);
    }
  }
  map.on('move', placeFlags);

  /** Starts and ends the close view of a climb. */
  function changeClimb(next) {
    if (next === climb) return;
    const isClose = Boolean(next);
    const wasClose = Boolean(climb);
    climb = next;
    if (isClose === wasClose || !in3d) return;
    fadeBuildings(isClose ? 0.15 : 0.5);
    scale = isClose ? 1 : replay?.scale ?? 1;
    drawn = -1;
    if (!isClose && showsAll() && following) overview();
  }

  /** What the sign says: the activity, or the way the user climbs, and floors from the start. */
  function describe(level) {
    const activity = climb ? '' : partAt(shown)?.label ?? '';
    const floors = describeClimb(level);
    return [activity, floors].filter(Boolean).join(' · ');
  }
  function describeClimb(level) {
    if (climbs.length === 0) return '';
    const floors = Math.round((level - startLevel) / FLOOR);
    const floor = floors === 0 ? 'Start floor' : 'Floor ' + (floors > 0 ? '+' : '−') + Math.abs(floors);
    if (!climb) return floors === 0 ? '' : floor;
    const way = levelAt(climb.levels, shown + 2, level) - levelAt(climb.levels, shown - 2, climb.levels[0][1]);
    const sign = Math.abs(way) < 0.4 ? '' : way > 0 ? ' ↑' : ' ↓';
    return (climb.kind === 'lift' ? 'Lift' : 'Stairs') + sign + ' · ' + floor;
  }

  function drawTowers(level) {
    if (!in3d) return;
    const begun = climbs.filter((entry) => entry.levels[0][0] <= shown);
    const inSteps = ([low, high]) => [Math.ceil(low / STEP), Math.ceil(high / STEP)];
    const key = JSON.stringify([
      Math.round(level / FLOOR),
      begun.map((entry) => [entry.place, inSteps(rangeOf(entry.levels))]),
    ]);
    if (key !== towersDrawn) {
      towersDrawn = key;
      map.getSource('towers').setData(collection(begun.flatMap(({ kind, place, angle, levels: own }) =>
        kind === 'lift' ? shaft(place, angle, rangeOf(own)) : stairs(place, angle, rangeOf(own), level))));
    }
    // A lift waits where the user left it.
    const lifts = begun.filter((entry) => entry.kind === 'lift');
    map.getSource('cabin').setData(collection(lifts
      .filter((entry, i) => !lifts.slice(i + 1).some((later) => String(later.place) === String(entry.place)))
      .map(({ place, angle, levels: own }) => cabin(place, angle, levelAt(own, shown, own[0][1])))));
  }

  let lastDraw = 0;
  function draw(time) {
    changeClimb(climbs.find(({ levels: own }) =>
      own[0][0] <= shown && shown <= own[own.length - 1][0]) ?? null);
    const gap = GAP * scale;
    // Up close, the raised path would hide the tower.
    const raised = in3d && !climb;
    const head = distanceAt(path, along, shown);
    const level = levelNow();
    const spot = climb && in3d ? spotOn(climb.kind, level) : [0, 0];
    // Slides over from the route to the stairs, and from one flight to the next.
    aside = mix(aside, spot, calm ? 1 : 1 - Math.exp(-Math.min(200, time - lastDraw) / 200));
    lastDraw = time;
    const angle = climb?.angle ?? heading ?? 0;
    const here = beside(pointAt(path, along, head), angle, aside[0], aside[1]);
    position = { here, level };
    const text = describe(level);
    if (floorSign.textContent !== text) floorSign.textContent = text;
    placeArrow();
    placeFlags();
    drawTowers(level);

    const done = lastUpTo(along, head);
    // A replay passes many points a second, too many to draw the whole path at each.
    const isFar = !replay || drawn < 0 || done < drawn || along[done] - along[drawn] > 25 * scale;
    if (done !== drawn && isFar) {
      drawn = done;
      map.getSource('past').setData(collection([
        ...lines(0, along[done], 'line'),
        ...(raised ? wall(along[done] - RAISED * scale, along[done] - gap, along[done], 'wall', 0) : []),
      ]));
    }
    const features = [];
    if (head > along[drawn]) {
      features.push(...lines(along[drawn], head, 'line'));
      if (raised) features.push(...wall(along[drawn] - gap, head - gap, head, 'wall', 0));
    }
    if (lightsOn(time) && !(climb && in3d)) {
      const reach = Math.min(LIGHT.reach * scale, head);
      const end = in3d ? head - gap : head;
      const to = end - reach * (1 - (time % LIGHT.time) / LIGHT.time);
      const from = Math.max(0, to - LIGHT.length * scale);
      if (to - from > 1) {
        features.push(...(in3d
          ? [feature('MultiPolygon', wall(from, to, head, '', 0).map((f) => f.geometry.coordinates),
            { kind: 'light-wall', top: heightAt(head - to) + 0.6 * scale })]
          : lines(from, to, 'light')));
      }
    }
    map.getSource('now').setData(collection(features));
    return { head, here, level };
  }
  // Light runs only while the user moves, which also saves the battery.
  const lightsOn = (time) => !calm && time - lastPoint < 7000;

  /** Turns the arrow, and the camera with it, smoothly. */
  function steer(head, here, level, elapsed) {
    const back = pointAt(path, along, Math.max(0, head - 12 * scale));
    // A replay knows where the path goes next, so it can turn in time.
    const next = replay ? pointAt(path, along, head + 12 * scale) : here;
    // During a climb the view stays as it is, at the corner of the tower.
    if (climb && in3d) {
      heading = heading === null || calm
        ? climb.view
        : heading + turn(heading, climb.view) * (1 - Math.exp(-elapsed / 450));
    } else if (apart(back, next) > 2) {
      const target = direction(back, next);
      heading = heading === null || calm
        ? target
        : heading + turn(heading, target) * (1 - Math.exp(-elapsed / 450));
    }
    pointer.setRotation(heading ?? 0);
    if (showsAll() || !following || touched) return false;
    const part = calm || !placed ? 1 : 1 - Math.exp(-elapsed / 350);
    const center = map.getCenter();
    const bearing = map.getBearing();
    const wantedZoom = climb ? CLIMB_ZOOM : replay ? replay.zoom : FOLLOW.zoom;
    const left = [
      turn(bearing, heading ?? 0), FOLLOW.pitch - map.getPitch(), wantedZoom - map.getZoom(),
      level - map.getCenterElevation(),
    ];
    map.jumpTo({
      center: mix(center.toArray(), here, part),
      bearing: bearing + left[0] * part,
      pitch: map.getPitch() + left[1] * part,
      zoom: map.getZoom() + left[2] * part,
      elevation: map.getCenterElevation() + left[3] * part,
      // Leaves more room ahead of the user than behind.
      padding: { top: map.getContainer().clientHeight * 0.35, bottom: 0, left: 0, right: 0 },
    });
    placed = true;
    return Math.abs(left[0]) > 0.5 || Math.abs(left[1]) > 0.5 || Math.abs(left[2]) > 0.01 ||
      Math.abs(left[3]) > 0.05 ||
      apart(center.toArray(), here) > 0.3;
  }

  let frame = null;
  let last = 0;
  function wake() {
    if (frame === null && path.length > 0) frame = requestAnimationFrame(animate);
  }
  function animate(time) {
    frame = null;
    const elapsed = Math.min(200, time - last);
    // 30 frames a second look smooth and use less battery than 60.
    if (elapsed < 30) return wake();
    last = time;
    if (glide) {
      const part = Math.min(1, (time - glide.start) / glide.time);
      shown = glide.from + (glide.to - glide.from) * Math.max(0, part);
      if (part === 1) glide = null;
    }
    if (replay?.playing) {
      replay.at = Math.min(replay.length, replay.at + (elapsed / 1000) * replay.speed);
      shown = replayTime(path, replay.clock, replay.at / replay.length);
      lastPoint = time;
      if (replay.at === replay.length) {
        replay.playing = false;
        replay.ended = true;
        lastPoint = -Infinity;
        if (following) overview();
      }
      tellReplay(replay.ended);
    }
    const { head, here, level } = draw(time);
    const turning = steer(head, here, level, elapsed);
    arrow.classList.toggle('moving', lightsOn(time));
    if (glide || turning || lightsOn(time) || replay?.playing) wake();
  }

  /** Whether the camera stands still with the whole route in view, instead of following. */
  const showsAll = () => !in3d || Boolean(replay && ((replay.still && !climb) || replay.ended));
  const boundsOf = (points) => points.reduce(
    (box, point) => box.extend(point.slice(0, 2)), new maplibregl.LngLatBounds());

  /** The whole route, with north at the top. From above, or at an angle at the end of a replay. */
  function overview() {
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.setCenterElevation(0);
    map.fitBounds(boundsOf(path), {
      padding: { top: 90, bottom: 40, left: 40, right: 40 },
      maxZoom: 16.5, pitch: replay && in3d ? 45 : 0, bearing: 0, animate: placed && !calm, duration: 900,
    });
    placed = true;
  }

  /** Goes to where the user probably is until GPS has found them. */
  window.showStart = (point) => {
    if (path.length > 0 || !point) return;
    map.jumpTo({ center: point, zoom: 14.5 });
    placed = true;
  };
  window.showRoute = (points, found, start) => {
    const isFirst = path.length === 0;
    const before = path.length ? path[path.length - 1][2] : -1;
    path = steady(points);
    if (path.length === 0) return;
    along = measure(path);
    drawn = -1;
    startLevel = start;
    levels = found.flatMap((entry) => entry.levels);
    // Climbs at one place share an angle: the way the user came from.
    const angles = {};
    const wasOn = climb ? climbs.indexOf(climb) : -1;
    climbs = found.map((entry) => {
      const distance = distanceAt(path, along, entry.levels[0][0]);
      const back = pointAt(path, along, Math.max(0, distance - 25));
      const at = pointAt(path, along, distance);
      angles[entry.place] ??= apart(back, at) > 5 ? direction(back, at) : 0;
      const view = angles[entry.place];
      return { ...entry, view, angle: view + CORNER };
    });
    if (wasOn >= 0) climb = climbs[wasOn] ?? null;
    if (replay) {
      replay.clock = replayClock(path, climbTimes(), partTimes());
      tellParts();
      plantFlags();
      return wake();
    }
    const end = path[path.length - 1][2];
    const left = along[along.length - 1] - distanceAt(path, along, shown);
    if (isFirst || calm || left > 200) {
      // After a pause in another app, do not replay everything that was missed.
      shown = end;
      glide = null;
    } else if (end > shown) {
      // Points come about every 3 seconds, so that is how long the way to the next one takes.
      const time = Math.min(3200, Math.max(800, (end - shown) * 1000));
      glide = { from: shown, to: end, start: performance.now(), time };
    }
    if (!isFirst && end > before) lastPoint = performance.now();
    if (!in3d && following) overview();
    wake();
  };

  const partTimes = () => parts.map(({ from, to }) => [from, to]);
  /** Tells the app at which part of the replay each activity begins and ends. */
  function tellParts() {
    if (!replay) return;
    send({ type: 'replayParts', ranges: partTimes().map((times) =>
      times.map((time) => replayPart(path, replay.clock, time))) });
  }

  window.showParts = (found) => {
    parts = found;
    drawn = -1;
    plantFlags();
    if (replay && path.length > 0) {
      replay.clock = replayClock(path, climbTimes(), partTimes());
      tellParts();
    }
    wake();
  };

  const climbTimes = () => climbs.map(({ levels: own }) => [own[0][0], own[own.length - 1][0]]);

  window.show3d = (on) => {
    in3d = on;
    climb = null;
    fadeBuildings(0.5);
    scale = replay?.scale ?? 1;
    drawn = -1;
    for (const layer of ['${BUILDINGS_3D}', 'past-wall', 'now-wall', 'light-wall',
      'steps', 'frames', 'cabins', 'glass']) {
      map.setLayoutProperty(layer, 'visibility', on ? 'visible' : 'none');
    }
    map.setLayoutProperty('buildings', 'visibility', on ? 'none' : 'visible');
    follow();
  };
  window.follow = () => {
    following = true;
    send({ type: 'following', following });
    if (path.length === 0) return;
    map.stop();
    if (showsAll()) overview();
    wake();
  };

  let told = 0;
  /** Tells the app how far the replay is, about 10 times a second. */
  function tellReplay(now) {
    if (!now && performance.now() - told < 100) return;
    told = performance.now();
    const { at, length, ended } = replay;
    send({ type: 'replay', part: at / length, seconds: shown, ended });
  }
  /** Opens a replay at the start of the route, or closes it and goes back to the user. */
  window.openReplay = (open) => {
    if (open === Boolean(replay) || path.length === 0) return;
    const total = along[along.length - 1];
    const length = Math.min(30, 20 + total / 1000) + Math.min(15, 3 * climbs.length) +
      Math.min(15, 1.5 * Math.max(0, parts.length - climbs.length));
    const bounds = boundsOf(path);
    const size = apart(bounds.getSouthWest().toArray(), bounds.getNorthEast().toArray());
    const wanted = Math.min(40, total / length / 25);
    // Following many laps of a small place would only spin the camera.
    const still = wanted > Math.max(1, size / 80);
    scale = open ? Math.max(1, still ? size / 150 : wanted) : 1;
    replay = open ? {
      at: 0, length, still, speed: 1, playing: false, ended: false,
      scale, clock: replayClock(path, climbTimes(), partTimes()), zoom: FOLLOW.zoom - Math.log2(scale),
    } : null;
    climb = null;
    fadeBuildings(0.5);
    towersDrawn = '';
    shown = open ? path[0][2] : path[path.length - 1][2];
    glide = null;
    heading = null;
    placed = false;
    drawn = -1;
    lastPoint = -Infinity;
    plantFlags();
    placeFlags();
    tellParts();
    follow();
  };
  window.playReplay = (playing, speed) => {
    if (!replay) return;
    if (playing && replay.ended) {
      Object.assign(replay, { at: 0, ended: false });
      placed = false;
      drawn = -1;
      follow();
    }
    Object.assign(replay, { playing, speed });
    wake();
  };
  window.seekReplay = (part) => {
    if (!replay) return;
    if (replay.ended) map.stop();
    Object.assign(replay, { at: part * replay.length, ended: false });
    shown = replayTime(path, replay.clock, part);
    tellReplay(true);
    wake();
  };
  for (const gesture of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart']) {
    map.on(gesture, ({ originalEvent }) => {
      if (!originalEvent || !following) return;
      following = false;
      send({ type: 'following', following });
    });
  }

  let kilometres = null;
  /** Celebrates each full kilometre at the place where the user reaches it. */
  window.showKilometres = (count) => {
    const isNew = kilometres !== null && count > kilometres;
    kilometres = count;
    if (!isNew || path.length === 0) return;
    const element = document.createElement('div');
    element.className = 'km';
    element.textContent = count + ' km';
    const flag = new maplibregl.Marker({ element, anchor: 'bottom', offset: [0, -34] })
      .setLngLat(pointer.getLngLat()).addTo(map);
    if (!calm) arrow.classList.add('burst');
    setTimeout(() => {
      flag.remove();
      arrow.classList.remove('burst');
    }, 5000);
  };
`;

export interface ReplayProgress {
  /** From 0 to 1. */
  part: number;
  /** Seconds since the start of the workout. */
  seconds: number;
  ended: boolean;
}

export interface ReplayControl {
  playing: boolean;
  speed: number;
  /** Where the user moved the replay to. The count tells apart moves to the same place. */
  seek: { part: number; count: number };
  onProgress: (progress: ReplayProgress) => void;
  /** Where in the replay, from 0 to 1, each activity begins and ends. */
  onParts?: (ranges: [from: number, to: number][]) => void;
}

interface Props {
  route: RoutePoint[];
  /** When the user paused, in the seconds of the route. */
  pauses: number[];
  climbs: Climb[];
  /** The activities of the workout, which colour the route. */
  parts: Part[];
  /** Metres covered so far. */
  distance: number;
  /** Shows the route again from its start instead of where the user is now. */
  replay: ReplayControl | null;
}

/** Last position that the phone knows, which needs no new GPS signal. */
function useStart() {
  const [start, setStart] = useState<[number, number] | null>(null);
  useEffect(() => {
    Location.getLastKnownPositionAsync()
      .then((last) => last && setStart([last.coords.longitude, last.coords.latitude]))
      // The map then starts zoomed out.
      .catch(() => {});
  }, []);
  return start;
}

/** Live map of a workout. It follows the user, and its arrow glides from point to point. */
export function RouteMap({ route, pauses, climbs, parts, distance, replay }: Props) {
  const [in3d, setIn3d] = useState(() => workouts.getSetting<boolean>(VIEW_SETTING) ?? true);
  const [following, setFollowing] = useState(true);
  const [recentred, setRecentred] = useState(0);
  const start = useStart();
  const points = useMemo(() => {
    const { path, climbs: placed, start: level } = toScene(route, pauses, climbs, start);
    return `showRoute(${JSON.stringify(path)}, ${JSON.stringify(placed)}, ${level})`;
  }, [route, pauses, climbs, start]);
  const activities = useMemo(
    () => JSON.stringify(parts.map(({ kind, from, to }) =>
      ({ from, to, label: PART_LABELS[kind], color: PART_COLORS[kind], flag: kind !== 'still', isClimb: kind === 'stairs' || kind === 'lift' }))),
    [parts],
  );
  return (
    <View style={styles.map}>
      <MapPage
        setup={ROUTE_SETUP}
        updates={[
          `show3d(${in3d})`,
          `showStart(${JSON.stringify(start)})`,
          points,
          `showParts(${activities})`,
          `showKilometres(${Math.floor(distance / 1000)})`,
          `follow(${recentred})`,
          `openReplay(${replay !== null})`,
          `seekReplay(${replay?.seek.part ?? 0}, ${replay?.seek.count ?? 0})`,
          `playReplay(${replay?.playing ?? false}, ${replay?.speed ?? 1})`,
        ]}
        onMessage={(message) => {
          if (message.type === 'following') {
            setFollowing((message as { type: string; following: boolean }).following);
          }
          if (message.type === 'replayParts') {
            replay?.onParts?.((message as { type: string; ranges: [number, number][] }).ranges);
          }
          if (message.type === 'replay') {
            replay?.onProgress(message as { type: string } & ReplayProgress);
          }
        }}
      />
      <View style={styles.switch}>
        <ViewSwitch
          in3d={in3d}
          onChange={(next) => {
            workouts.setSetting(VIEW_SETTING, next);
            setIn3d(next);
          }}
        />
      </View>
      {!following && <LocateButton onPress={() => setRecentred((count) => count + 1)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1 },
  switch: { position: 'absolute', top: 16, right: 16 },
});
