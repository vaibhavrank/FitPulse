import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

import { thinRoute } from '../geo';
import { colors } from '../theme';
import type { RoutePoint } from '../types';
import { LEAFLET_CSS, LEAFLET_JS } from './leaflet.generated';

const MAX_DRAWN_POINTS = 2000;

/** Identifies the app to OpenStreetMap, as its tile usage policy requires. */
const PAGE_URL = 'https://github.com/vaibhavrank/FitPulse';

const HTML = `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<style>${LEAFLET_CSS} html, body, #map { height: 100%; margin: 0; background: #e5e7eb; }</style>
</head>
<body>
<div id="map"></div>
<script>${LEAFLET_JS}</script>
<script>
  const map = L.map('map', { zoomControl: false }).setView([20, 0], 1);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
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
</script>
</body>
</html>`;

export function RouteMap({ route }: { route: RoutePoint[] }) {
  const webView = useRef<WebView<object>>(null);
  const [loaded, setLoaded] = useState(false);
  const script = useMemo(() => {
    const points = thinRoute(route, MAX_DRAWN_POINTS).map(([lon, lat]) => [lat, lon]);
    return `showRoute(${JSON.stringify(points)}); true;`;
  }, [route]);

  useEffect(() => {
    if (loaded) webView.current?.injectJavaScript(script);
  }, [loaded, script]);

  return (
    <WebView<object>
      ref={webView}
      style={styles.map}
      source={{ html: HTML, baseUrl: PAGE_URL }}
      applicationNameForUserAgent="FitPulse"
      onLoadEnd={() => setLoaded(true)}
      onShouldStartLoadWithRequest={({ url }) => {
        // Only the attribution link leaves the map; it belongs in the browser.
        if (!url.startsWith('https://www.openstreetmap.org/')) return true;
        void Linking.openURL(url);
        return false;
      }}
    />
  );
}

const styles = StyleSheet.create({ map: { flex: 1, borderRadius: 12 } });
