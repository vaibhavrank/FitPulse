# FitPulse Android App

Records workouts with GPS, counts floors on stair climbs, shows stairs and lifts in 3D, keeps them on the phone, and sends them when there is a connection. Built with Expo and React Native.

## Install it

No Android tools are needed to build the app, because GitHub builds it:

1. Open [Android APK](https://github.com/vaibhavrank/FitPulse/actions/workflows/android-apk.yml) on GitHub and select **Run workflow**. Keep the addresses to use [the hosted servers](../docs/hosting.md).
2. When the run finishes, download `FitPulse` from its **Artifacts** on the phone, unzip it, and open `app-release.apk`. No cable is needed.

To use a backend on your computer instead, enter `http://localhost:8000` and `http://localhost:8080` as the addresses, start the [backend](../README.md#run-it-locally), connect the phone with USB debugging on, and run:

```bash
adb install -r app-release.apk
adb reverse tcp:8000 tcp:8000 && adb reverse tcp:8080 tcp:8080
```

Repeat the `adb reverse` commands each time you reconnect the cable. Workouts recorded without it wait on the phone. Accounts on your computer and on the hosted servers are separate.

Installing over an existing copy keeps its workouts. Increase `versionCode` in `app.config.ts` for every release.

For alerts, first save the contents of `google-services.json` as the repository secret `GOOGLE_SERVICES_JSON`. The backend needs its own key, described in [Set up alerts](#set-up-alerts).

**This build is for testing.** It is signed with the debug key that every Expo project shares, so anyone could make an update that a phone accepts. Before giving the app to other people, sign it with a private key of your own and use `https` addresses.

## Change it

You need Node 22.13 or later, Android Studio with an emulator or a phone in USB debugging mode, and the [backend running](../README.md#run-it-locally). The app does not run in Expo Go, because Expo Go cannot record in the background.

```bash
cd mobile
npm install
npm run android        # builds the app, installs it and starts the development server
```

By default the app looks for the backend at `10.0.2.2`, which is how an emulator reaches your computer. For a phone on a USB cable, forward the ports instead:

```bash
adb reverse tcp:8000 tcp:8000 && adb reverse tcp:8080 tcp:8080
EXPO_PUBLIC_API_URL=http://localhost:8000 EXPO_PUBLIC_SCORING_URL=http://localhost:8080 npm run android
```

The app allows unencrypted `http` only when one of these addresses uses it. Use `https` for anything other than local development.

## Try offline recording

1. Sign in, join a squad and start a run.
2. Turn on Airplane Mode, move around, and finish the run. It shows "Waiting to send".
3. Turn Airplane Mode off. The run is sent, and its XP appears once on the leaderboard.

On an emulator, play a route under *Extended controls > Location*.

## Set up alerts

The app and backend work without this, but send no push notifications. Both files below must come from the same Firebase project.

1. Create a project in the [Firebase console](https://console.firebase.google.com/), and add an Android app with the package name `com.vaibhavrank.fitpulse`.
2. Download `google-services.json` and put it in `mobile/`. Build the app again with `npm run android`, or see [Install it](#install-it) to have GitHub build it.
3. Under *Project settings > Service accounts*, generate a private key. Save it as `secrets/firebase.json` in the repository's main folder.
4. Set `FIREBASE_CREDENTIALS_FILE=/run/fitpulse-secrets/firebase.json` in `.env`, and run `docker compose up -d --build`. The log of `scoring-springboot` says "Push notifications are on".

The private key lets anyone send alerts to your users. Git ignores both files; never share the key.

To see an alert, sign in, allow notifications, and complete a challenge with a target of one workout. An emulator needs a system image with Google Play.

## Connect a fitness band

*You > Open band data* shows floors, steps, distance and heart rate from any band whose app shares to [Health Connect](https://developer.android.com/health-and-fitness/health-connect), and explains how to turn that on. It needs Android 9 or later; before Android 14, Health Connect is a separate app. Floors appear only if the band counts them and its app shares them.

Before publishing on Google Play, complete the health apps declaration in the Play Console for the five health permissions in `app.config.ts`, and link a privacy policy. Android's permission dialog has a privacy policy link that opens FitPulse.

## How it works

| Path | Contents |
| :--- | :--- |
| `src/recording/` | GPS recording in an Android foreground service. Each point is saved at once, so closing the app loses nothing. |
| `src/db/` | Workouts and route points in SQLite. After a new install or on another phone, the app adds the user's latest 100 workouts from the server. |
| `src/sync/` | The queue: sends waiting workouts and removes them only after the server has answered |
| `src/api/` | API client, with token renewal |
| `src/store/` | Redux state for sign-in and sync |
| `src/push/` | Registers the phone for alerts at sign-in and removes it at sign-out |
| `src/map/` | Routes, territories and 3D buildings, drawn by MapLibre with OpenStreetMap data from [OpenFreeMap](https://openfreemap.org). During a workout the map follows the user in 3D, and an arrow glides along the route between GPS points. A paused or finished workout can be replayed on the same map in 20 to 30 seconds; once a workout is sent, its replay needs a connection. A route is drawn offline too; the streets need a connection. The floor a user sets stays on the phone. `floorCounts.json` holds the recorded number of floors of 416,000 buildings in and around India, and `scripts/floor-counts.py` updates it. For any other building, the app asks the server what other users said, and otherwise asks the user once. |
| `src/stairs/` | Stair climbs: counts floors from the change in air pressure, and draws and replays the way through the building. Lifts are drawn but do not count. The user can correct the count, or tap for each floor on a phone without a pressure sensor. |
| `src/height/` | Finds stairs and lifts, up and down, during runs, walks and stair climbs. A lift is faster than anyone climbs, or goes up without any steps. `scene.ts` places them on the route, and `src/map/towers.ts` draws them as a staircase and a glass shaft. They stay on the phone and earn no XP on runs and walks. |
| `src/bands/` | What fitness bands recorded, read from Health Connect, with a comparison to the user's last days. It stays on the phone and earns no XP. `brands.ts` holds the setup steps for each brand; others work too. |
| `modules/height-sensor/` | Android module for air pressure and shaking. Unlike expo-sensors, it goes on with the screen off, for which it keeps the processor awake during a run or walk. |

## Test it

```bash
npm run typecheck
npm test
npm run test:live      # the offline queue against the running backend
```
