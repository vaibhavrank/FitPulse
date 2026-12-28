import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { thinRoute } from '../geo';
import { colors } from '../theme';
import type { RoutePoint } from '../types';
import { MapPage } from './MapPage';
import { FIRST_LABEL } from './style';

const MAX_DRAWN_POINTS = 2000;

export const ROUTE_SETUP = `
  map.addSource('route', { type: 'geojson', data: collection([]) });
  map.addLayer({
    id: 'route', type: 'line', source: 'route', filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '${colors.primary}', 'line-width': 5 },
  }, '${FIRST_LABEL}');
  map.addLayer({
    id: 'position', type: 'circle', source: 'route', filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': 7, 'circle-color': '${colors.primary}',
      'circle-stroke-width': 3, 'circle-stroke-color': '#FFFFFF',
    },
  });
  window.showRoute = (points) => {
    if (points.length === 0) return map.getSource('route').setData(collection([]));
    map.getSource('route').setData(collection([
      ...(points.length > 1 ? [feature('LineString', points)] : []),
      feature('Point', points[points.length - 1]),
    ]));
    const bounds = points.reduce((box, point) => box.extend(point), new maplibregl.LngLatBounds());
    map.fitBounds(bounds, { padding: 30, maxZoom: 16, animate: false });
  };
`;

export function RouteMap({ route }: { route: RoutePoint[] }) {
  const updates = useMemo(() => {
    const points = thinRoute(route, MAX_DRAWN_POINTS).map(([lon, lat]) => [lon, lat]);
    return [`showRoute(${JSON.stringify(points)})`];
  }, [route]);
  return (
    <View style={styles.frame}>
      <MapPage setup={ROUTE_SETUP} updates={updates} />
    </View>
  );
}

const styles = StyleSheet.create({ frame: { flex: 1, borderRadius: 12, overflow: 'hidden' } });
