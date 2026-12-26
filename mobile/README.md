# FitPulse Android App

Records workouts with GPS, keeps them on the phone, and sends them when there is a connection. Built with Expo and React Native.

## Run it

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

## How it works

| Path | Contents |
| :--- | :--- |
| `src/recording/` | GPS recording in an Android foreground service. Each point is saved at once, so closing the app loses nothing. |
| `src/db/` | Workouts and route points in SQLite |
| `src/sync/` | The queue: sends waiting workouts and removes them only after the server has answered |
| `src/api/` | API client, with token renewal |
| `src/store/` | Redux state for sign-in and sync |
| `src/map/` | Routes and territories on an OpenStreetMap map. A route is drawn offline too; the map images need a connection. |

## Test it

```bash
npm run typecheck
npm test
npm run test:live      # the offline queue against the running backend
```
