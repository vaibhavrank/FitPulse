# FitPulse Android App

Records workouts with GPS, works out by itself when the user walks, runs, cycles, climbs stairs or takes a lift, shows this on a 3D map, keeps them on the phone, and sends them when there is a connection. Built with Expo and React Native.

## Install it

No Android tools are needed to build the app, because GitHub builds it:

1. Open [Android APK](https://github.com/vaibhavrank/FitPulse/actions/workflows/android-apk.yml) on GitHub and select **Run workflow**. Keep the addresses if your phone connects by USB. For [the hosted version](../docs/hosting.md), enter its two `https` addresses, and skip step 3: the APK can be installed on the phone directly.
2. When the run finishes, download `FitPulse` from its **Artifacts** and unzip it.
3. Start the [backend](../README.md#run-it-locally), connect the phone with USB debugging on, and run:

```bash
adb install -r app-release.apk
adb reverse tcp:8000 tcp:8000 && adb reverse tcp:8080 tcp:8080
```

Repeat the `adb reverse` commands each time you reconnect the cable. Workouts recorded without it wait on the phone.

`-r` updates an installed copy and keeps its workouts. Increase `versionCode` in `app.config.ts` for every release.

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

1. Sign in, join a squad and select **Start**.
2. Turn on Airplane Mode, move around, and finish. The workout shows "Waiting to send".
3. Turn Airplane Mode off. The workout is sent, and its XP appears once on the leaderboard.

On an emulator, play a route under *Extended controls > Location*.

## Set up alerts

The app and backend work without this, but send no push notifications. Both files below must come from the same Firebase project.

1. Create a project in the [Firebase console](https://console.firebase.google.com/), and add an Android app with the package name `com.vaibhavrank.fitpulse`.
2. Download `google-services.json` and put it in `mobile/`. Build the app again with `npm run android`, or see [Install it](#install-it) to have GitHub build it.
3. Under *Project settings > Service accounts*, generate a private key. Save it as `secrets/firebase.json` in the repository's main folder.
4. Set `FIREBASE_CREDENTIALS_FILE=/run/fitpulse-secrets/firebase.json` in `.env`, and run `docker compose up -d --build`. The log of `scoring-springboot` says "Push notifications are on".

The private key lets anyone send alerts to your users. Git ignores both files; never share the key.

To see an alert, sign in, allow notifications, and complete a challenge with a target of one workout. An emulator needs a system image with Google Play.

## How it works

| Path | Contents |
| :--- | :--- |
| `src/recording/` | GPS recording in an Android foreground service. Each point is saved at once, so closing the app loses nothing. |
| `src/db/` | Workouts and route points in SQLite. After a new install or on another phone, the app adds the user's latest 100 workouts from the server. |
| `src/sync/` | The queue: sends waiting workouts and removes them only after the server has answered |
| `src/api/` | API client, with token renewal |
| `src/store/` | Redux state for sign-in and sync |
| `src/push/` | Registers the phone for alerts at sign-in and removes it at sign-out |
| `src/map/` | Routes, territories and 3D buildings, drawn by MapLibre with OpenStreetMap data from [OpenFreeMap](https://openfreemap.org). During a workout the map follows the user in 3D, and an arrow glides along the route between GPS points. A paused or finished workout can be replayed on the same map in 20 to 60 seconds. The replay names each activity, with its time and its distance or floors, and marks on the map where it began; a tap on an activity jumps to it. `story.ts` words this. An indoor workout without a route is replayed in the drawing of a building; once a workout is sent, its replay needs a connection. A route is drawn offline too; the streets need a connection. The floor a user sets stays on the phone. `floorCounts.json` holds the recorded number of floors of 416,000 buildings in and around India, and `scripts/floor-counts.py` updates it. For any other building, the app asks the server what other users said, and otherwise asks the user once. |
| `src/stairs/` | Stair climbs, offered only on a phone without a pressure sensor, and the replay of stairs without a map. Counts floors from the change in air pressure, and draws and replays the way through the building. Lifts are drawn but do not count. The user can correct the count, or tap for each floor on a phone without a pressure sensor. |
| `src/detect/` | Works out what the user does each second: standing still, walking, running, cycling or riding in a vehicle. `steps.ts` finds the rhythm of steps, `speed.ts` the speed, and `activity.ts` the most likely sequence of activities, so that later seconds correct earlier ones. `parts.ts` joins them into parts and puts the stairs and lifts between them, and `measure.ts` measures distance and height of each part. The server gets the parts and gives XP for each. The phone keeps the movement of its latest 20 workouts, and **Share movement data** in History sends it to someone who improves the detection. It has no places in it. |
| `src/recording/sensing.ts` | The only listener to the sensors. It belongs to no screen, so it goes on while another tab is open. |
| `src/height/` | Finds stairs and lifts, up and down, during every activity. A lift is faster than anyone climbs, or goes up without any steps. `scene.ts` places them on the route, and `src/map/towers.ts` draws them as a staircase and a glass shaft. The server keeps them, so that a replay on another phone shows them too. Stairs earn XP by the floor; lifts earn none. |
| `modules/height-sensor/` | Android module for air pressure and movement. Without a pressure sensor it sends only movement. Unlike expo-sensors, it goes on with the screen off, for which it keeps the processor awake during a workout. |

## Test it

```bash
npm run typecheck
npm test
npm run test:live      # the offline queue against the running backend
```
