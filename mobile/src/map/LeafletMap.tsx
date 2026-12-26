import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

import { LEAFLET_CSS, LEAFLET_JS } from './leaflet.generated';

/** Identifies the app to OpenStreetMap, as its tile usage policy requires. */
const PAGE_URL = 'https://github.com/vaibhavrank/FitPulse';

const page = (script: string) => `<!DOCTYPE html>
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
  ${script}
</script>
</body>
</html>`;

interface Props {
  /** JavaScript that sets up the map once, after `map` exists. */
  setup: string;
  /** JavaScript to run in the page once it has loaded, and again when it changes. */
  update: string;
  /** Receives what the page sends with `window.ReactNativeWebView.postMessage`. */
  onMessage?: (data: string) => void;
}

/** OpenStreetMap page inside the app. Leaflet itself does not need a connection. */
export function LeafletMap({ setup, update, onMessage }: Props) {
  const webView = useRef<WebView<object>>(null);
  const [loaded, setLoaded] = useState(false);
  const source = useMemo(() => ({ html: page(setup), baseUrl: PAGE_URL }), [setup]);

  useEffect(() => {
    if (loaded) webView.current?.injectJavaScript(`${update}; true;`);
  }, [loaded, update]);

  return (
    <WebView<object>
      ref={webView}
      style={styles.map}
      source={source}
      applicationNameForUserAgent="FitPulse"
      onLoadEnd={() => setLoaded(true)}
      onMessage={({ nativeEvent }) => onMessage?.(nativeEvent.data)}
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
