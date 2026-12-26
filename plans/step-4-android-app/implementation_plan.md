# Step 4 Implementation Plan: Android App

## 1. Objective
An Android app to sign in, join a squad, record a workout with GPS and see the leaderboard. A workout finished without a connection is scored once after reconnecting. Part of the [plan for the remaining work](../remaining_work_plan.md).

## 2. Design Decisions
1. **Save first, send later.** Every workout goes through the same SQLite queue, online or not, so there is one path to test.
2. **The phone creates the `event_id`** when recording starts. After a lost answer the same workout is sent again, and the server counts it once.
3. **Foreground service instead of the background location permission.** Recording continues with the screen off, behind a visible notification, and the app never asks to read the location at all times.
4. **Every GPS point is saved when it arrives.** If Android closes the app, the user can continue or finish with the route so far.
5. **Leaflet and OpenStreetMap** need no API key. Leaflet is built into the app, so the route appears offline.
6. **A new app that follows FitTrack.** The sign-in state, API client and distance formula follow the existing React app. Its screens are web pages and cannot run in React Native.
7. **`GET /api/v1/squads/{id}/members`** is new. The scoring service only knows user IDs, and the leaderboard needs names.

## 3. Known Limits
- Workouts are sent while the app is open. If it is closed before reconnecting, they are sent when it is next opened.
- There is no pause button. Time includes breaks.
- OpenStreetMap's public map server is for light use. A public release needs a map provider.

## 4. Exit Criteria
- [x] With the real app code and backend, workouts queued offline and sent twice after a lost answer are scored once (`npm run test:live`).
- [x] The JavaScript bundle for Android builds.
- [ ] The app is built, installed and checked in Airplane Mode on a phone or emulator, including GPS with the screen off.
