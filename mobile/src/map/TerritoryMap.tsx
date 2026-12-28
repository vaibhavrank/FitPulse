import { useMemo } from 'react';

import type { MapBox, Territory } from '../api/fitpulse';
import { colors } from '../theme';
import { type Building, FLOOR_HEIGHT, floorName } from './floors';
import { MapPage } from './MapPage';
import { BUILDINGS_3D, FIRST_LABEL } from './style';
import { territoryShapes } from './territories';

/** Below this zoom level areas are too small to see, and too many to load. */
const MIN_ZOOM = 10;
/** Close enough to tell floors apart. */
const ZOOM_3D = 17.2;

export const TERRITORY_SETUP = `
  const side = ['case', ['get', 'mine'], '${colors.primary}', '${colors.rival}'];
  map.addSource('areas', { type: 'geojson', data: collection([]) });
  map.addLayer({
    id: 'areas', type: 'fill', source: 'areas', filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': side, 'fill-opacity': 0.28 },
  }, 'buildings');
  map.addLayer({
    id: 'borders', type: 'line', source: 'areas', filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': side, 'line-width': 3 },
  }, 'buildings');

  map.addSource('mine', { type: 'geojson', data: collection([]) });
  // Drawn before the other buildings, so that it shows through the ones in front.
  map.addLayer({
    id: 'mine', type: 'fill-extrusion', source: 'mine',
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': ['case', ['get', 'floor'], '${colors.you}', '#A9C5F5'],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-height': ['get', 'top'],
    },
  }, '${BUILDINGS_3D}');

  map.addSource('me', { type: 'geojson', data: collection([]) });
  map.addLayer({
    id: 'me', type: 'circle', source: 'me',
    paint: {
      'circle-radius': 8, 'circle-color': '${colors.you}',
      'circle-stroke-width': 3, 'circle-stroke-color': '#FFFFFF',
    },
  });

  window.showAreas = ({ areas, borders }) => map.getSource('areas').setData(collection([
    ...areas.map(({ ring, mine }) => feature('Polygon', [ring], { mine })),
    ...borders.map(({ line, mine }) => feature('LineString', line, { mine })),
  ]));

  function reportView() {
    const b = map.getBounds();
    const box = map.getZoom() < ${MIN_ZOOM} ? null : {
      west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(),
    };
    send({ type: 'view', box });
  }
  map.on('moveend', reportView);

  let in3d = false;
  let me = null;
  window.showMe = (point) => {
    me = point;
    map.getSource('me').setData(collection([feature('Point', point)]));
    map.jumpTo({ center: point, zoom: in3d ? ${ZOOM_3D} : 13 });
    guess();
  };

  map.touchZoomRotate.disableRotation();
  map.touchPitch.disable();
  window.show3d = (on) => {
    if (on === in3d) return;
    in3d = on;
    for (const gesture of [map.touchZoomRotate, map.touchPitch]) {
      const name = gesture === map.touchPitch ? '' : 'Rotation';
      gesture[(on ? 'enable' : 'disable') + name]();
    }
    for (const layer of ['${BUILDINGS_3D}', 'mine']) {
      map.setLayoutProperty(layer, 'visibility', on ? 'visible' : 'none');
    }
    map.setLayoutProperty('buildings', 'visibility', on ? 'none' : 'visible');
    map.easeTo(on
      ? { pitch: 55, bearing: -20, zoom: Math.max(${ZOOM_3D}, map.getZoom()) }
      : { pitch: 0, bearing: 0 });
    label();
    guess();
  };

  const rings = ({ type, coordinates }) => (type === 'Polygon' ? [coordinates] : coordinates);
  const inRing = ([x, y], ring) => {
    let inside = false;
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1];
      const [bx, by] = ring[i];
      if ((ay > y) !== (by > y) && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) inside = !inside;
    }
    return inside;
  };
  /** The map data joins buildings of the same height into one feature, so take them apart. */
  const allBuildings = () =>
    map.querySourceFeatures('map', { sourceLayer: 'building' }).flatMap(({ geometry, properties }) =>
      rings(geometry).map((shape) => ({ shape, height: properties.render_height ?? 0 })));
  /** Whether two shapes cover the same ground. Neighbours that only share a wall do not. */
  function overlap(a, b) {
    const reaches = ([ring], [other]) => {
      const centre = middle(ring);
      return ring.some((corner) =>
        inRing(corner.map((value, axis) => value + (centre[axis] - value) * 0.01), other));
    };
    return reaches(a, b) || reaches(b, a);
  }
  function boxOf(pieces) {
    const corners = pieces.flatMap(({ shape }) => shape[0]);
    const [xs, ys] = [0, 1].map((axis) => corners.map((corner) => corner[axis]));
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const size = ([west, south, east, north]) => (east - west) * (north - south);
  /** Every piece of the building at a point: tiles cut buildings at their edges. */
  function buildingAt(point) {
    const all = allBuildings();
    const hits = all.filter(({ shape }) => inRing(point, shape[0]));
    if (hits.length === 0) return null;
    const belongsTo = (hit) => (piece) =>
      hit === piece || (hit.height === piece.height && overlap(hit.shape, piece.shape));
    // A detailed building is drawn in parts, inside an outline that is larger than each of them.
    const outline = hits.reduce((a, b) => (size(boxOf([a])) >= size(boxOf([b])) ? a : b));
    const box = boxOf(all.filter(belongsTo(outline)));
    return {
      height: Math.max(...hits.map(({ height }) => height)),
      middle: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2],
      shape: all.filter((piece) => hits.some((hit) => belongsTo(hit)(piece)))
        .map(({ shape }) => shape),
    };
  }
  /** The building drawn at a place on the screen, which can be a wall or roof above other ground. */
  function buildingDrawnAt(place, all) {
    const ground = map.unproject(place).toArray();
    const camera = map.transform.getCameraLngLat().toArray();
    const altitude = map.transform.getCameraAltitude();
    const sightAt = (height) =>
      ground.map((value, axis) => value + ((camera[axis] - value) * height) / altitude);
    // Follow the line of sight down from the camera to the first building it meets.
    const tallest = Math.min(altitude, all.reduce((most, { height }) => Math.max(most, height), 0));
    for (let height = tallest; height > 0; height -= 1) {
      const point = sightAt(height);
      const hit = all.find((one) => one.height >= height && inRing(point, one.shape[0]));
      if (hit) return hit;
    }
    return all.find(({ shape }) => inRing(ground, shape[0]));
  }

  // Finding a building needs its map tile, so both of these wait until it has loaded.
  let wanted = null;
  let guessing = false;
  function guess() {
    guessing = in3d && me !== null;
    search();
  }
  function search() {
    if (wanted) {
      const found = buildingAt(wanted.point);
      if (found) {
        draw(found, wanted);
        wanted = null;
      }
    }
    if (guessing && map.areTilesLoaded() && !map.isMoving()) {
      guessing = false;
      const found = buildingAt(me);
      if (found) pick(me, found, true);
    }
  }
  map.on('idle', search);
  const pick = ([longitude, latitude], { height, middle }, guessed) =>
    send({ type: 'building', building: { longitude, latitude, height, middle }, guessed });
  map.on('click', ({ point }) => {
    if (!in3d) return;
    const all = allBuildings();
    // A finger is less exact than a point, so try around it too.
    const places = [[0, 0], [0, -12], [0, 12], [-12, 0], [12, 0]];
    for (const [x, y] of places) {
      const hit = buildingDrawnAt([point.x + x, point.y + y], all);
      if (!hit) continue;
      const at = middle(hit.shape[0]);
      const found = buildingAt(at);
      if (found) pick(at, found, false);
      return;
    }
  });
  /** A point inside a ring, also when the ring is L-shaped. */
  function middle(ring) {
    const mean = [0, 1].map((axis) =>
      ring.slice(1).reduce((sum, corner) => sum + corner[axis], 0) / (ring.length - 1));
    if (inRing(mean, ring)) return mean;
    for (let i = 2; i < ring.length; i++) {
      const point = [0, 1].map((axis) => (ring[i - 2][axis] + ring[i - 1][axis] + ring[i][axis]) / 3);
      if (inRing(point, ring)) return point;
    }
    return ring[0];
  }

  const tag = document.createElement('div');
  tag.style.cssText = 'background:${colors.you};color:#fff;font-weight:700;font-size:15px;' +
    'padding:7px 13px;border-radius:14px;white-space:nowrap;pointer-events:none';
  const marker = new maplibregl.Marker({ element: tag, anchor: 'bottom' });
  let tagged = null;
  /** Keeps the tag just above the roof. */
  function label() {
    // The tag already says where the user is.
    map.setLayoutProperty('me', 'visibility', tagged && in3d ? 'none' : 'visible');
    if (!tagged || !in3d) return marker.remove();
    const metresPerPixel =
      (40075016.7 * Math.cos((tagged.point[1] * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
    const rise = (tagged.top / metresPerPixel) * Math.sin((map.getPitch() * Math.PI) / 180);
    marker.setLngLat(tagged.point).setOffset([0, -rise - 12]).addTo(map);
  }
  map.on('move', label);

  function draw({ height, shape }, { point, floor, floors, name }) {
    const step = ${FLOOR_HEIGHT};
    // The map does not know every height, so never draw less than its floors need.
    const top = Math.max(height, (floors ?? (floor ?? 0) + 1) * step);
    const parts = floor === null
      ? [[0, top, false]]
      : [[0, floor * step, false], [floor * step, (floor + 1) * step, true], [(floor + 1) * step, top, false]];
    // Slightly larger than the building it covers, so that the two do not flicker.
    const grown = shape.map((polygon) => polygon.map((ring) => {
      const centre = middle(polygon[0]);
      return ring.map((corner) => corner.map((value, axis) =>
        centre[axis] + (value - centre[axis]) * 1.02));
    }));
    map.getSource('mine').setData(collection(parts
      .filter(([base, end]) => end - base > 0.1)
      .map(([base, end, isFloor]) =>
        feature('MultiPolygon', grown, { base, top: end + (end === top ? 0.3 : 0), floor: isFloor }))));
    tag.textContent = name;
    tagged = name ? { point, top } : null;
    label();
  }
  window.showBuilding = (building) => {
    wanted = building;
    if (building) return search();
    tagged = null;
    map.getSource('mine').setData(collection([]));
    label();
  };
`;

export interface Position {
  latitude: number;
  longitude: number;
  at: number;
}

type Message =
  | { type: 'view'; box: MapBox | null }
  | { type: 'building'; building: Building; guessed: boolean };

interface Props {
  /** The map moves here whenever `at`, the time it was measured, changes. */
  position: Position | null;
  territories: Territory[];
  squadId: string;
  in3d: boolean;
  building: Building | null;
  floor: number | null;
  /** How many the building has, if known. */
  floors: number | null;
  /** Called after each move with the visible box, or null when zoomed out too far. */
  onViewChange: (box: MapBox | null) => void;
  /** Called when the user taps a building in 3D, or is in one according to GPS. */
  onBuilding: (building: Building, guessed: boolean) => void;
}

export function TerritoryMap(props: Props) {
  const { position, territories, squadId, in3d, building, floor, floors } = props;
  const areas = useMemo(
    () => `showAreas(${JSON.stringify(territoryShapes(territories, squadId))})`,
    [territories, squadId],
  );
  const mine = building && {
    point: [building.longitude, building.latitude],
    floor,
    floors,
    name: floor === null ? '' : `You · ${floorName(floor)}`,
  };
  return (
    <MapPage
      setup={TERRITORY_SETUP}
      updates={[
        `show3d(${in3d})`,
        position ? `showMe([${position.longitude}, ${position.latitude}], ${position.at})` : '',
        areas,
        `showBuilding(${JSON.stringify(mine)})`,
      ]}
      onMessage={(data) => {
        const message = data as Message;
        if (message.type === 'view') props.onViewChange(message.box);
        else props.onBuilding(message.building, message.guessed);
      }}
    />
  );
}
