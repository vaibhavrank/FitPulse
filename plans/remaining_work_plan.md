# Plan for the Remaining Work

Weeks 1–6 of the [roadmap](./README.md) are built. This plan orders what is left. Steps are done from top to bottom, one pull request per step, each merged into `main` before the next one that depends on it.

| Step | Delivers | Needs | Status |
| :--- | :--- | :--- | :--- |
| 1. Login | Accounts, squads, server-side XP | — | [Built](./step-1-login/implementation_plan.md) |
| 2. Speed | Outbox worker sends events in batches; several API processes | — | [Built](../docs/benchmarks.md) |
| 3. Offline sync | `POST /api/v1/activities/sync` and stored GPS routes | 1 | [Built](./step-3-offline-sync/implementation_plan.md) |
| 4. Android app | Sign-in, GPS tracking, offline queue | 1, 3 | [Built](./step-4-android-app/implementation_plan.md), not yet tried on a phone |
| 5. Territories | Areas claimed from GPS routes | 3 | [Built](./step-5-territories/implementation_plan.md) |
| 6. Challenges | Squad goals with targets and completion | 1 | [Built](./step-6-challenges/implementation_plan.md) |
| 7. Push notifications | Alerts for challenges, territories and streaks | 4, 5, 6 | [Built](./step-7-push-notifications/implementation_plan.md), not yet tried with a real Firebase project |
| 8. Release | Installable Android app and final documentation | 4–7 | [Built](../mobile/README.md#install-it), for testing on your own phone |

Login comes first because the Android app, offline sync and notifications all need to know who the user is. Challenges come before notifications because "challenge completed" is one of the alerts.

## Step 1: Login
- Register, sign in, refresh, sign out, and read your own profile.
- Create a squad, join one with an invite code, and list your squads.
- Submitting an activity takes the user from the token and requires squad membership. The server calculates XP and rejects impossible activities.
- The scoring service requires a token for leaderboards and challenge progress.

**Done when** nobody can submit for another user, for a squad they have not joined, or with XP of their own choosing.

## Step 2: Speed
- Send each outbox batch to Kafka together, confirm it once and commit it once.
- Poll again at once while a full batch was waiting, instead of sleeping.
- Repeat the Week 6 load tests.

**Done when** the outbox is no longer the slowest stage, each squad's events stay in order, and no activity is lost or counted twice. If the API still misses 500 requests per second, move the outbox worker into its own process and run several API processes.

## Step 3: Offline Sync
- Accept several finished workouts in one request, each with its own `event_id`, `occurred_at` and GPS points.
- Report a result per workout, so that one bad workout does not block the others.
- Calculate distance from the GPS points and store the route.

**Done when** sending the same batch twice counts each workout once.

## Step 4: Android App
- React Native (Expo) app: sign in, choose a squad, record a workout with foreground and background GPS, see the route on a map, view leaderboards.
- Keep finished workouts in SQLite and send them when the connection returns.
- Reuse the state and API code of the existing FitQuest React app if it is available.

**Done when** a workout finished in Airplane Mode is scored exactly once after reconnecting.

## Step 5: Territories
- Turn closed GPS loops into map cells and publish `territory.claimed` through the outbox.
- Consume the event in the scoring service, record who controls each cell by `occurred_at`, and count cells per squad.
- Add an endpoint for the map and show it in the app.

**Done when** a loop that arrives late cannot take a cell from a squad that claimed it afterwards.

## Step 6: Challenges
- Squad goals with a type (distance, XP, activities), a target, and start and end dates.
- Progress counted in the scoring service by `occurred_at`; each challenge completes once.

**Done when** progress and completion are correct for duplicate and late events.

## Step 7: Push Notifications
- Register device tokens with `POST /api/v1/devices/register`.
- Send Firebase alerts for a completed challenge, a lost territory and a streak at risk. Skip alerts that are out of date when an offline workout arrives.

**Needs from the project owner:** a Firebase project.

## Step 8: Release
- Build an installable APK and check it end to end. GitHub Actions builds it instead of EAS Build, so no Expo account is needed.
- Update the README and the architecture diagram.

## Before Opening It to the Public
Not part of the roadmap, but needed before real users sign up: HTTPS, limits on repeated sign-in attempts, email confirmation, password reset, account deletion, and signing keys of your own for tokens and for the app.
