import { useMemo } from 'react';

import { thinRoute } from '../geo';
import { colors } from '../theme';
import type { RoutePoint } from '../types';
import { LeafletMap } from './LeafletMap';

const MAX_DRAWN_POINTS = 2000;

const SETUP = `
  const line = L.polyline([], { color: '${colors.primary}', weight: 5 }).addTo(map);
  const position = L.circleMarker([0, 0], {
    radius: 7, color: '#fff', weight: 3, fillColor: '${colors.primary}', fillOpacity: 1,
  });
  function showRoute(points) {
    line.setLatLngs(points);
    if (points.length === 0) return position.remove();
    position.setLatLng(points[points.length - 1]).addTo(map);
    map.fitBounds(line.getBounds(), { padding: [30, 30], maxZoom: 17, animate: false });
  }
`;

export function RouteMap({ route }: { route: RoutePoint[] }) {
  const update = useMemo(() => {
    const points = thinRoute(route, MAX_DRAWN_POINTS).map(([lon, lat]) => [lat, lon]);
    return `showRoute(${JSON.stringify(points)})`;
  }, [route]);
  return <LeafletMap setup={SETUP} update={update} />;
}
