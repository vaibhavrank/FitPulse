import type { StyleSpecification } from 'maplibre-gl';

/** Free map data that needs no key: https://openfreemap.org */
export const TILES_URL = 'https://tiles.openfreemap.org/planet';

/** Territories, routes and other data go below this layer, so that names stay readable. */
export const FIRST_LABEL = 'road-names';
export const BUILDINGS_3D = 'buildings-3d';

const NAME = ['coalesce', ['get', 'name:en'], ['get', 'name']] as const;
const HALO = { 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.5 };

const road = (id: string, classes: string[], minzoom: number, widths: number[]) => ({
  id,
  type: 'line',
  source: 'map',
  'source-layer': 'transportation',
  minzoom,
  filter: ['match', ['get', 'class'], classes, true, false],
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: {
    'line-color': '#FFFFFF',
    'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, widths[0], 18, widths[1]],
  },
});

/** A light, quiet street map that lets routes and territories stand out. */
export const DAYLIGHT = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: { map: { type: 'vector', url: TILES_URL } },
  light: { anchor: 'viewport', color: '#FFFFFF', intensity: 0.25 },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': '#E4EAEF' } },
    {
      id: 'green',
      type: 'fill',
      source: 'map',
      'source-layer': 'landcover',
      filter: ['match', ['get', 'class'], ['grass', 'wood'], true, false],
      paint: { 'fill-color': '#CFE6CF', 'fill-antialias': false },
    },
    {
      id: 'park',
      type: 'fill',
      source: 'map',
      'source-layer': 'park',
      paint: { 'fill-color': '#CFE6CF', 'fill-opacity': 0.7 },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'map',
      'source-layer': 'water',
      paint: { 'fill-color': '#B5D6EC' },
    },
    {
      id: 'rivers',
      type: 'line',
      source: 'map',
      'source-layer': 'waterway',
      paint: { 'line-color': '#B5D6EC', 'line-width': 1.5 },
    },
    road('paths', ['path', 'track'], 14, [0.3, 3]),
    road('streets', ['minor', 'service'], 12, [0.5, 12]),
    road('main-roads', ['primary', 'secondary', 'tertiary'], 8, [1.2, 20]),
    road('highways', ['motorway', 'trunk'], 5, [1.8, 24]),
    {
      id: 'buildings',
      type: 'fill',
      source: 'map',
      'source-layer': 'building',
      minzoom: 14,
      paint: { 'fill-color': '#D6DEE6', 'fill-outline-color': '#C3CDD8' },
    },
    {
      id: BUILDINGS_3D,
      type: 'fill-extrusion',
      source: 'map',
      'source-layer': 'building',
      minzoom: 14,
      filter: ['!', ['has', 'hide_3d']],
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': '#F1F5F9',
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5],
        'fill-extrusion-opacity': 0.75,
      },
    },
    {
      id: FIRST_LABEL,
      type: 'symbol',
      source: 'map',
      'source-layer': 'transportation_name',
      minzoom: 14,
      layout: {
        'symbol-placement': 'line',
        'text-field': NAME,
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
      },
      paint: { 'text-color': '#526173', ...HALO },
    },
    {
      id: 'place-names',
      type: 'symbol',
      source: 'map',
      'source-layer': 'place',
      maxzoom: 16,
      layout: {
        'text-field': NAME,
        'text-font': ['Noto Sans Bold'],
        'text-size': ['match', ['get', 'class'], ['city', 'state', 'country'], 16, 13],
        'text-max-width': 8,
      },
      paint: { 'text-color': '#334155', ...HALO },
    },
  ],
} as unknown as StyleSpecification;
