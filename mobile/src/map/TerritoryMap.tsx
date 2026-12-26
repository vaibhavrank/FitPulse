import { useMemo } from 'react';

import type { MapBox, Territory } from '../api/fitpulse';
import { colors } from '../theme';
import { LeafletMap } from './LeafletMap';

/** Below this zoom level areas are too small to see, and too many to load. */
const MIN_ZOOM = 11;

const SETUP = `
  const areas = L.layerGroup().addTo(map);
  function reportView() {
    const b = map.getBounds();
    const box = map.getZoom() < ${MIN_ZOOM} ? null : {
      west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(),
    };
    window.ReactNativeWebView.postMessage(JSON.stringify(box));
  }
  function showAreas(territories) {
    areas.clearLayers();
    for (const [points, mine] of territories) {
      const color = mine ? '${colors.primary}' : '${colors.rival}';
      L.polygon(points, { color, weight: 2, fillOpacity: 0.35, interactive: false }).addTo(areas);
    }
  }
  map.on('moveend', reportView);
`;

interface Props {
  center: { latitude: number; longitude: number } | null;
  territories: Territory[];
  squadId: string;
  /** Called after each move with the visible box, or null when zoomed out too far. */
  onViewChange: (box: MapBox | null) => void;
}

export function TerritoryMap({ center, territories, squadId, onViewChange }: Props) {
  // A new centre moves the map; new areas must not.
  const move = center
    ? `if (window.center !== '${center.latitude},${center.longitude}') {
         window.center = '${center.latitude},${center.longitude}';
         map.setView([${center.latitude}, ${center.longitude}], 14);
       }`
    : '';
  const areas = useMemo(
    () =>
      JSON.stringify(
        territories.map((area) => [
          area.boundary.map(([lon, lat]) => [lat, lon]),
          area.squad_id === squadId,
        ]),
      ),
    [territories, squadId],
  );
  return (
    <LeafletMap
      setup={SETUP}
      update={`${move}
 showAreas(${areas})`}
      onMessage={(data) => onViewChange(JSON.parse(data))}
    />
  );
}
