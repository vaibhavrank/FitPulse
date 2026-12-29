import * as Location from 'expo-location';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { workouts } from '../db';
import { isPauseBetween, thinRoute } from '../geo';
import { colors } from '../theme';
import type { RoutePoint } from '../types';
import { LocateButton, ViewSwitch } from './MapControls';
import { MapPage } from './MapPage';
import { PATH_SCRIPT } from './path';
import { BUILDINGS_3D } from './style';

const MAX_DRAWN_POINTS = 2000;
const VIEW_SETTING = 'workout_in_3d';

export const ROUTE_SETUP = `
  ${PATH_SCRIPT}
  const FOLLOW = { zoom: 17.6, pitch: 60 };
  /** Metres of the path behind the user that stand up from the ground in 3D. */
  const RAISED = 400;
  /** Metres and milliseconds of each light that runs along the path. */
  const LIGHT = { reach: 160, length: 22, time: 2200 };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 'past' changes at each GPS point and 'now' in every frame, so 'now' stays small.
  for (const id of ['past', 'now']) {
    map.addSource(id, { type: 'geojson', data: collection([]) });
  }
  const line = (id, source, kind, paint) => map.addLayer({
    id, type: 'line', source, filter: ['==', ['get', 'kind'], kind],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint,
  }, '${BUILDINGS_3D}');
  for (const source of ['past', 'now']) {
    line(source + '-glow', source, 'line',
      { 'line-color': '${colors.trail}', 'line-width': 16, 'line-blur': 12, 'line-opacity': 0.45 });
  }
  for (const source of ['past', 'now']) {
    line(source + '-line', source, 'line', { 'line-color': '${colors.primary}', 'line-width': 6 });
  }
  line('light', 'now', 'light', { 'line-color': '#CCFBF1', 'line-width': 4, 'line-blur': 1 });
  const raise = (id, source, kind, color, opacity) => map.addLayer({
    id, type: 'fill-extrusion', source, filter: ['==', ['get', 'kind'], kind],
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': color, 'fill-extrusion-opacity': opacity,
      'fill-extrusion-height': ['get', 'top'],
    },
  });
  raise('past-wall', 'past', 'wall', '${colors.trail}', 0.7);
  raise('now-wall', 'now', 'wall', '${colors.trail}', 0.7);
  raise('light-wall', 'now', 'light-wall', '#F0FDFA', 0.9);
  // The path matters more than the buildings around it.
  map.setPaintProperty('${BUILDINGS_3D}', 'fill-extrusion-opacity', 0.5);

  const style = document.createElement('style');
  style.textContent =
    '.me{width:52px;height:52px;pointer-events:none}.me svg{position:absolute;inset:0}' +
    '.me i{position:absolute;inset:0;border-radius:50%;background:${colors.trail};opacity:0}' +
    '.moving i{animation:pulse 2.2s ease-out infinite}' +
    '.burst i{animation:pulse .8s ease-out 4;background:${colors.you}}' +
    '@keyframes pulse{from{transform:scale(.4);opacity:.6}to{transform:scale(2);opacity:0}}' +
    '.km{padding:7px 14px;border-radius:16px;background:${colors.you};color:#fff;' +
    'font-weight:700;font-size:17px;pointer-events:none}';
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
        return feature('Polygon', [ring], { kind, top: heightAt(head - at) + extra });
      });
  }

  const lines = (from, to, kind) =>
    between(path, along, from, to).map((part) => feature('LineString', part, { kind }));

  function draw(time) {
    const gap = GAP * scale;
    const head = distanceAt(path, along, shown);
    const here = pointAt(path, along, head);
    pointer.setLngLat(here).addTo(map);

    const done = lastUpTo(along, head);
    // A replay passes many points a second, too many to draw the whole path at each.
    const isFar = !replay || drawn < 0 || done < drawn || along[done] - along[drawn] > 25 * scale;
    if (done !== drawn && isFar) {
      drawn = done;
      map.getSource('past').setData(collection([
        ...lines(0, along[done], 'line'),
        ...(in3d ? wall(along[done] - RAISED * scale, along[done] - gap, along[done], 'wall', 0) : []),
      ]));
    }
    const features = [];
    if (head > along[drawn]) {
      features.push(...lines(along[drawn], head, 'line'));
      if (in3d) features.push(...wall(along[drawn] - gap, head - gap, head, 'wall', 0));
    }
    if (lightsOn(time)) {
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
    return { head, here };
  }
  // Light runs only while the user moves, which also saves the battery.
  const lightsOn = (time) => !calm && time - lastPoint < 7000;

  /** Turns the arrow, and the camera with it, smoothly. */
  function steer(head, here, elapsed) {
    const back = pointAt(path, along, Math.max(0, head - 12 * scale));
    // A replay knows where the path goes next, so it can turn in time.
    const next = replay ? pointAt(path, along, head + 12 * scale) : here;
    if (apart(back, next) > 2) {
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
    const left = [
      turn(bearing, heading ?? 0), FOLLOW.pitch - map.getPitch(), (replay ? replay.zoom : FOLLOW.zoom) - map.getZoom(),
    ];
    map.jumpTo({
      center: mix(center.toArray(), here, part),
      bearing: bearing + left[0] * part,
      pitch: map.getPitch() + left[1] * part,
      zoom: map.getZoom() + left[2] * part,
      // Leaves more room ahead of the user than behind.
      padding: { top: map.getContainer().clientHeight * 0.35, bottom: 0, left: 0, right: 0 },
    });
    placed = true;
    return Math.abs(left[0]) > 0.5 || Math.abs(left[1]) > 0.5 || Math.abs(left[2]) > 0.01 ||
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
    const { head, here } = draw(time);
    const turning = steer(head, here, elapsed);
    arrow.classList.toggle('moving', lightsOn(time));
    if (glide || turning || lightsOn(time) || replay?.playing) wake();
  }

  /** Whether the camera stands still with the whole route in view, instead of following. */
  const showsAll = () => !in3d || Boolean(replay && (replay.still || replay.ended));
  const boundsOf = (points) => points.reduce(
    (box, point) => box.extend(point.slice(0, 2)), new maplibregl.LngLatBounds());

  /** The whole route, with north at the top. From above, or at an angle at the end of a replay. */
  function overview() {
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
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
  window.showRoute = (points) => {
    const isFirst = path.length === 0;
    const before = path.length ? path[path.length - 1][2] : -1;
    path = steady(points);
    if (path.length === 0) return;
    along = measure(path);
    drawn = -1;
    if (replay) {
      replay.clock = replayClock(path);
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

  window.show3d = (on) => {
    in3d = on;
    drawn = -1;
    for (const layer of ['${BUILDINGS_3D}', 'past-wall', 'now-wall', 'light-wall']) {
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
    const length = Math.min(30, 20 + total / 1000);
    const bounds = boundsOf(path);
    const size = apart(bounds.getSouthWest().toArray(), bounds.getNorthEast().toArray());
    const wanted = Math.min(40, total / length / 25);
    // Following many laps of a small place would only spin the camera.
    const still = wanted > Math.max(1, size / 80);
    scale = open ? Math.max(1, still ? size / 150 : wanted) : 1;
    replay = open ? {
      at: 0, length, still, speed: 1, playing: false, ended: false,
      clock: replayClock(path), zoom: FOLLOW.zoom - Math.log2(scale),
    } : null;
    shown = open ? path[0][2] : path[path.length - 1][2];
    glide = null;
    heading = null;
    placed = false;
    drawn = -1;
    lastPoint = -Infinity;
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
}

interface Props {
  route: RoutePoint[];
  /** When the user paused, in the seconds of the route. */
  pauses: number[];
  /** Metres covered so far. */
  distance: number;
  /** Shows the route again from its start instead of where the user is now. */
  replay: ReplayControl | null;
}

/** The route as the map page expects it: thinned, and with a mark after each pause. */
function toPath(route: RoutePoint[], pauses: number[]): number[][] {
  return thinRoute(route, MAX_DRAWN_POINTS).map((point, i, all) =>
    i > 0 && isPauseBetween(all[i - 1], point, pauses) ? [...point, 1] : point,
  );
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
export function RouteMap({ route, pauses, distance, replay }: Props) {
  const [in3d, setIn3d] = useState(() => workouts.getSetting<boolean>(VIEW_SETTING) ?? true);
  const [following, setFollowing] = useState(true);
  const [recentred, setRecentred] = useState(0);
  const start = useStart();
  const points = useMemo(
    () => `showRoute(${JSON.stringify(toPath(route, pauses))})`,
    [route, pauses],
  );
  return (
    <View style={styles.map}>
      <MapPage
        setup={ROUTE_SETUP}
        updates={[
          `show3d(${in3d})`,
          `showStart(${JSON.stringify(start)})`,
          points,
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
