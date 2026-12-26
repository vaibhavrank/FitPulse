# Step 6 Implementation Plan: Challenges

## 1. Objective
A squad sets itself a goal, sees its progress, and completes it once. Part of the [plan for the remaining work](../remaining_work_plan.md).

## 2. Rules
- Any member can start a challenge for distance, XP or number of workouts, with a target and an end within a year. It can start up to a day in the past, so that it covers the whole of today.
- An activity counts if it happened from the start up to the end, whenever it is synced.
- A challenge completes when its target is reached. The completion time is when the activity that reached the target happened, and it does not change afterwards. Progress goes on past the target.

## 3. Design Decisions
1. **The ingestion service accepts challenges**, because it knows who is in a squad. It publishes `challenge.created`, and the scoring service keeps the challenge. The services still talk only through Kafka.
2. **The phone creates the `challenge_id`**, so a retry does not create a second challenge.
3. **Progress is added up from stored activities** (`scoring.scored_activities`), not counted along the way. Late activities, and activities scored before the challenge arrived, are then right without special cases.
4. **Both consumers hold the squad's leaderboard row** while they look for completed challenges. A challenge and an activity handled at the same moment cannot miss each other.

## 4. Speed
Working through a backlog of 8,000 activities on the development machine, one run each:

| Version | Scored per second |
| :--- | ---: |
| Before this step | 413 |
| With this step | 482 |
| With this step, and a running challenge in every squad | 378 |

The first two differ by less than such runs vary, so the extra work is not visible without challenges. If every squad has a running challenge, scoring is slower than the API's limit of about 490 per second and would fall behind at full load. One consumer thread does all the scoring today; the topic's three partitions allow three.

## 5. Known Limits
- Challenges cannot be changed or cancelled, and a squad can have any number of them.
- Activities scored before this step do not count.
- Each activity adds up all the squad's activities in the period, so very large squads with long challenges are slower.

## 6. Exit Criteria
- [x] Progress and completion are correct for duplicate, late and out-of-period activities, against real Kafka and PostgreSQL.
- [x] A challenge that is delivered twice exists once and completes once.
- [x] A workout synced by the app's own code completes a challenge on the full running system.
