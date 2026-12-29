# Plan for the FitPulse Experience: Replay, Daily Features and Themes

Continues the [plan for the remaining work](./remaining_work_plan.md), whose Steps 1–8 are built. It covers 40 items: 12 for the replay and live map (S), 16 for daily use (F) and 12 for themes (T).

**Nothing here is started. Work begins when the owner has seen the [theme demo](https://claude.ai/artifact/4PDdHiJLDUonX8vM3z5Qvy) and chosen the themes.**

## How we work through it
- One step is one pull request, merged before the next step that needs it.
- A step is done when its "Done when" line is true, type checks and tests pass, and its items are ticked in the [checklist](#checklist-of-all-items).
- An item that is dropped or postponed stays in the checklist with the reason, so nothing disappears silently.
- The [constitution](../CONSTITUTION.md) applies: scoring stays in the Java service, services talk only through events, and time means `occurred_at`.
- New tables get a new script in `infra/postgres/init/` that is safe to run again.

## Order of steps

| Step | Delivers | Items | Needs | Size |
| :--- | :--- | :--- | :--- | :--- |
| 9. Better GPS data | Speed, height and accuracy saved; smoother path | S9, S10, S11 | — | Medium |
| 10. Switchable themes | Theme setting with the simple colour themes | T1, T2, T6, T10 | Theme choice | Medium |
| 11. Pace in the replay | Path coloured by pace, live pace | S1, S2 | 9 | Small |
| 12. Help during a workout | Voice, auto-pause, loop preview | F1, F2, F4 | 9 | Medium |
| 13. Stats and weekly goal | Trends, personal bests, goal with rest days | F5, F6 | — | Medium |
| 14. Ghost race | Race an earlier run, live or in replay | S4 | 11 | Medium |
| 15. HIIT intervals | Interval timer and its timeline | F3, S12 | — | Medium |
| 16. Illustrated themes | Themes with their own drawings; moving figure | T3, T4, T5, T7, T8, T9, S5 | 10 | Large |
| 17. Replay moments | Highlights and territory capture | S3, S6 | 11 | Medium |
| 18. Route privacy | Hidden start and end | F15 | — | Medium |
| 19. Squad life | Reactions, run plans, squad colour | F12, F13, T12 | 10 | Large |
| 20. Battles and rewards | Weekly squad battles, themes to unlock | F14, T11 | 16, 19 | Large |
| 21. Squad replay | Several members on one map | S7 | 17, 18 | Large |
| 22. Suggested loops | Routes by time that win territory | F7 | 12 | Large |
| 23. Smart reminders | Reminders with weather and air quality | F8 | 13 | Medium |
| 24. Strength | Sets, reps and rest timer | F9 | 15 | Large |
| 25. Widget and Health Connect | Home screen widget, watch and sleep data | F10, F11 | 13 | Large |
| 26. Share as video | Vertical clip of a replay | S8 | 17, 18 | Large |
| 27. Live location | Link for a trusted contact | F16 | 18 | Large |

Steps 9–15 improve what every user sees and mostly stay on the phone. Privacy (18) comes before everything that shows a route to someone else (21, 26, 27).

## Step 9: Better GPS data
- Save `speed`, `altitude` and `accuracy` with each point in `locationTask.ts` and `db/workouts.ts`. Add the columns to existing phones as `floors_climbed` was added.
- Keep raw points. Smooth a copy with a Kalman filter that trusts accurate points more, and use it for drawing and pace.
- Measure distance the same way as the server (`app/geo.py`). If smoothing should change distance or XP, change both together.
- Send the new values as an optional field of `/activities/sync` and store them with the route. Without this, they are lost once a workout is sent, because the phone then reads its route from the server.
- Snapping to roads is a later option, only if real runs still zigzag. It needs road data and can put a runner on the wrong side of a park.
- **Owner:** record at least one run, one walk and one ride on a real phone, one of them between tall buildings.

**Done when** old and new phones both keep their workouts, and a recorded run replays without visible zigzags.

## Step 10: Switchable themes
- Replace the fixed `colors` in `theme.ts` with named themes and a `useTheme()` hook. 11 files import it today, and 17 lines hold colours of their own.
- Make `DAYLIGHT` in `map/style.ts` a function of a theme. Pass the theme to `RouteMap`, `TerritoryMap`, `towers.ts` and the stair drawings.
- Remove `userInterfaceStyle: 'light'`; set the status bar and the recording notification to match.
- Add "Theme" to the You tab, saved in the phone's settings. Include "Same as phone", which switches between Daylight and Night run.
- Ship Daylight, Night run, Pure black and High contrast. High contrast also makes the numbers larger.
- Package each theme's font with the app, because it must work offline.

**Done when** every screen follows the theme without a restart, a test checks that all text reaches 4.5:1 contrast, and no colour is written outside the theme files.

## Step 11: Pace in the replay
- Colour the path by pace, compared with the runner's own average for that workout, and add a small key. Colours must differ in lightness too, for colour-blind users.
- Show pace over the last 30 seconds next to time and distance. Cycling shows km/h.

**Done when** the colours match known fast and slow parts of a test route, and pauses are not shown as slow running.

## Step 12: Help during a workout
- **Voice:** speak time, distance and pace at each kilometre with `expo-speech`. Trigger it from the recording task, so that it works with the screen off. Lower music while speaking.
- **Auto-pause:** stop the clock when the user stands still for some seconds and start it again on movement. GPS must stay on, unlike in a normal pause, which stops it. Off by default for stair climbs.
- **Loop preview:** show how far it is to close the loop and which area it would claim. Use the server's rules (`app/territories.py`), so that the preview never promises too much.

**Done when** a run in the pocket with music gives every announcement, and waiting at traffic lights adds no time.

## Step 13: Stats and weekly goal
- Stats at the top of History: this week, the last 12 weeks, and personal bests for 1, 5 and 10 km and most floors.
- Today a phone restores only the latest 100 workouts, so bests need either a server summary or a clear "since" date.
- Personal goal: active days or minutes a week, with planned rest days that do not count as missed.
- The squad streak keeps its rule. It is shared, and one member's workout already keeps it for everyone.

**Done when** the numbers match a hand-checked set of workouts, and a rest day never shows as a failure.

## Step 14: Ghost race
- Suggest earlier workouts of the same type that start nearby and follow a similar route. Let the user pick "last" or "best".
- Show the ghost as a pale arrow, with "12 s ahead" or "behind" by distance along the route.
- Save the chosen route on the phone before the start, so that it works offline. Works live and in the replay.

**Done when** racing a copy of the same run stays level, and leaving the route hides the gap instead of showing a wrong one.

## Step 15: HIIT intervals
- Work and rest times, number of rounds, warm-up and saved presets, with sound, vibration and voice.
- HIIT has no background service today, so add one, or Android will stop the timer when the screen is off.
- Save the rounds and replay them as a timeline of work and rest blocks.

**Done when** a 20-minute session with the screen off stays within one second of a stopwatch.

## Step 16: Illustrated themes and moving figure
- Turf war with raised land, Trail guide with contour lines, Neon city, Retro arcade with coins, Sunrise to night, and the festival editions Diwali, Holi and Monsoon.
- Sunrise to night uses the sun's position at the user's place, calculated on the phone.
- Festival editions have start and end dates in the app and can be turned off.
- Contour lines need height data that the current map source does not have. Find a free source first; otherwise use plain hill shading or leave them out.
- Moving figure: runner, walker and cyclist, with steps that follow the measured speed. It replaces the arrow where a theme asks for it.
- All movement respects the phone's "remove animations" setting.

**Done when** each chosen theme matches its demo on a real phone at 30 frames a second or better.

## Step 17: Replay moments
- Find the fastest kilometre, the largest climb and the final stretch. Slow down there with a short caption. At most three in one replay.
- When a loop closes, fill the area with the squad's colour. Use the claims the server confirmed.

**Done when** the replay still lasts under 45 seconds, and highlights are right on test routes.

## Step 18: Route privacy
- Each user can hide the first and last 200 m (adjustable), and add private places such as home.
- Apply it on the server to every route shown to anyone else. Today only the owner can read a route.
- Tell users that claimed areas on the map can still show roughly where someone runs, and consider leaving out areas around private places.

**Done when** a test shows that no response to another user contains a hidden point.

## Step 19: Squad life
- **Reactions:** a feed of the squad's workouts without routes, and a few reactions. Alerts for them are grouped.
- **Run plans:** "Who's running at 6 pm?" with time, meeting point and answers, and a reminder before the start.
- **Squad colour:** the squad picks one of about ten colours that stay readable in every theme. Rivals always differ from it.
- Let members choose which alerts they get, which is not possible today.

**Done when** two phones in one squad see each other's reactions and answers, and members of other squads cannot.

## Step 20: Battles and rewards
- **Battles:** two squads of similar size compete for a week by XP per active member. Counted in the scoring service by `occurred_at`, with some hours of grace for late workouts.
- **Unlocked themes:** some themes open with XP or streaks. The scoring service decides, not the phone. Daylight, Night run, Pure black and High contrast stay free for everyone, because people need them to read the app.

**Done when** late and repeated events give the same winner.

## Step 21: Squad replay
- Members choose to share a workout. Up to eight shared routes start together on one map, each with a name and colour.
- Only routes that passed Step 18 are used.

**Done when** eight routes play smoothly on a mid-range phone, and withdrawing a share removes the route.

## Step 22: Suggested loops
- Ask for a time or distance and offer about three loops from here, with the areas each would win.
- Needs a routing service for walking paths. Compare running one ourselves with a hosted one by cost, limits and coverage in India. Send it only an approximate start.
- Warn that a route is not checked for safety. Prefer lit main roads after dark where the map says so.

**Done when** suggested loops are within 10% of the requested length and can be walked.

## Step 23: Smart reminders
- Learn the usual training times on the phone and remind the user before them. Quiet on rest days and after a workout.
- Add weather and air quality for a rounded location from a free service. Suggest an indoor workout when the air is bad.

**Done when** nobody gets more than one reminder a day, and all of it can be turned off.

## Step 24: Strength
- New activity type `STRENGTH`: exercises, sets, reps, weight, rest timer and the previous values to beat.
- It touches the event contract, the Python and Java types, XP rules, database, app and tests. The consumer must accept it before the app sends it.
- XP by time with a daily limit, because weights cannot be verified.

**Done when** a gym session recorded offline is scored exactly once.

## Step 25: Widget and Health Connect
- **Widget:** streak, weekly goal and a Start button.
- **Health Connect:** read steps, sleep and heart rate, and write workouts. Ask for each permission only when it is used.
- Imported steps earn no XP, because they could be counted twice. Health data stays on the phone.

**Done when** the widget updates after a workout, and refusing every permission leaves the app fully usable.

## Step 26: Share as video
- Record the replay as a vertical clip of about 15 seconds with distance, time and pace, in the user's theme.
- First test whether the map page can record itself on the phone (`captureStream` and `MediaRecorder`). If not, try an Android encoder.
- Step 18 applies, and the preview shows exactly what will be shared. Keep the OpenStreetMap credit visible.

**Done when** a clip plays in WhatsApp and Instagram.

## Step 27: Live location
- The user starts it for one workout and sends a link. It stops at the end of the workout or after a time limit.
- The link has a long random key, shows only the latest position, and can be withdrawn at once. Positions are deleted afterwards.
- If the signal is lost, the page says how old the position is. The app must not promise emergency help.

**Done when** an ended or withdrawn link shows nothing.

## Checklist of all items

**Replay and live map**
- [ ] S1 Path coloured by pace (11)
- [ ] S2 Live pace in the replay (11)
- [ ] S3 Highlights (17)
- [ ] S4 Race your last run (14)
- [ ] S5 Moving figure (16)
- [ ] S6 Territory capture (17)
- [ ] S7 Squad replay (21)
- [ ] S8 Share as video (26)
- [ ] S9 Save speed, altitude and accuracy (9)
- [ ] S10 Smoother path (9)
- [ ] S11 Real workouts recorded (9, owner)
- [ ] S12 HIIT timeline (15)

**Daily use**
- [ ] F1 Voice updates (12)
- [ ] F2 Auto-pause (12)
- [ ] F3 HIIT interval timer (15)
- [ ] F4 Loop preview (12)
- [ ] F5 Personal stats (13)
- [ ] F6 Weekly goal with rest days (13)
- [ ] F7 Suggested loops (22)
- [ ] F8 Smart reminders with weather and air quality (23)
- [ ] F9 Strength logging (24)
- [ ] F10 Home screen widget (25)
- [ ] F11 Health Connect (25)
- [ ] F12 Reactions (19)
- [ ] F13 Run plans (19)
- [ ] F14 Squad battles (20)
- [ ] F15 Hidden start and end (18)
- [ ] F16 Live location link (27)

**Themes** (which ones ship depends on the owner's choice)
- [ ] T1 Switchable themes (10)
- [ ] T2 Night run (10)
- [ ] T3 Turf war (16)
- [ ] T4 Trail guide (16)
- [ ] T5 Neon city (16)
- [ ] T6 Pure black (10)
- [ ] T7 Retro arcade (16)
- [ ] T8 Sunrise to night (16)
- [ ] T9 Festival editions: Diwali, Holi, Monsoon (16)
- [ ] T10 High contrast (10)
- [ ] T11 Themes unlocked with XP or streaks (20)
- [ ] T12 Squad colour (19)

## What the owner decides or provides

| When | What |
| :--- | :--- |
| Before Step 10 | Which themes to build |
| During Step 9 | A few real workouts recorded on a phone |
| Before Step 19 | A Firebase project, for alerts on real phones |
| Before Step 22 | A routing service, and whether it may cost money |
| Before Step 27, or any public release | The [safety work for real users](./remaining_work_plan.md#before-opening-it-to-the-public) |
