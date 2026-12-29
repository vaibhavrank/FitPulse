import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

import { MAPLIBRE_CSS, MAPLIBRE_JS } from './maplibre.generated';
import { DAYLIGHT, TILES_URL } from './style';

/** Identifies the app to the map server. */
const PAGE_URL = 'https://github.com/vaibhavrank/FitPulse';
const CREDITS = /^https:\/\/(www\.)?(openstreetmap\.org|openmaptiles\.org|openfreemap\.org)\//;

export const mapPage = (setup: string) => `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<style>
  ${MAPLIBRE_CSS}
  html, body, #map { height: 100%; margin: 0; background: #E4EAEF; font-family: sans-serif; }
  #message { padding: 24px; color: #334155; }
</style>
</head>
<body>
<div id="map"></div>
<script>${MAPLIBRE_JS}</script>
<script>
  const send = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message));
  const collection = (features) => ({ type: 'FeatureCollection', features });
  const feature = (type, coordinates, properties = {}) =>
    ({ type: 'Feature', properties, geometry: { type, coordinates } });
  let map;
  try {
    map = new maplibregl.Map({
      container: 'map',
      style: ${JSON.stringify(DAYLIGHT)},
      center: [0, 20],
      zoom: 0,
      maxPitch: 65,
      attributionControl: { compact: false },
    });
  } catch (error) {
    document.getElementById('map').innerHTML =
      '<p id="message">This phone cannot draw the map. Updating "Android System WebView" in the Play Store may help. Recording still works.</p>';
  }
  if (map) {
    // MapLibre does not ask again for what it could not get without a connection.
    let retry;
    map.on('error', ({ sourceId, error }) => {
      if (sourceId !== 'map' || error.status > 0 || retry) return;
      retry = setTimeout(() => {
        retry = undefined;
        map.getSource('map').setUrl('${TILES_URL}');
      }, 10000);
    });
    map.once('style.load', () => {
      ${setup}
      send({ type: 'ready' });
    });
  }
</script>
</body>
</html>`;

interface Props {
  /** JavaScript that sets up the map once. Functions for `updates` go on `window`. */
  setup: string;
  /** JavaScript to run once the map is ready. Each entry runs again when it changes. */
  updates: string[];
  /** Receives what the page sends with `send`. */
  onMessage?: (message: { type: string }) => void;
}

/** Street map inside the app. MapLibre itself does not need a connection. */
export function MapPage({ setup, updates, onMessage }: Props) {
  const webView = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  const source = useMemo(() => ({ html: mapPage(setup), baseUrl: PAGE_URL }), [setup]);
  const run = (script: string) => webView.current?.injectJavaScript(`${script}; true;`);

  return (
    <>
      <WebView<object>
        ref={webView}
        style={styles.map}
        source={source}
        applicationNameForUserAgent="FitPulse"
        onLoadStart={() => setReady(false)}
        onMessage={({ nativeEvent }) => {
          const message = JSON.parse(nativeEvent.data);
          if (message.type === 'ready') setReady(true);
          else onMessage?.(message);
        }}
        onShouldStartLoadWithRequest={({ url }) => {
          // Only the credits leave the map; they belong in the browser.
          if (!CREDITS.test(url)) return true;
          void Linking.openURL(url);
          return false;
        }}
      />
      {ready && updates.map((script, index) => <Update key={index} script={script} run={run} />)}
    </>
  );
}

function Update({ script, run }: { script: string; run: (script: string) => void }) {
  // Only the script decides when to run again.
  useEffect(() => run(script), [script]);
  return null;
}

const styles = StyleSheet.create({ map: { flex: 1 } });
