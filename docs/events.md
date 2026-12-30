# FitQuest Domain Event Contracts (`v1.0.0`)

## 1. Bounded Contexts & Partitioning Rules
- **Producer Context (`ingestion-service`):** Owns activity capture, GPS track validation, and user/device registration.
- **Consumer Context (`scoring-service`):** Owns XP calculation, streak evaluation, squad leaderboards, and territory control.
- **Partition Key Strategy:** Every event about a squad **must** use `squad_id` (UTF-8 UUID string) as the Kafka message key. `MemberUpdatedEvent` is about a person and uses `user_id`. This guarantees all state transitions for a given squad land on the exact same Kafka partition and are processed strictly in order.

---

## 2. Event Catalog

### 2.1 `ActivityCompletedEvent`
- **Topic:** `fitquest.activities`
- **DLT Topic:** `fitquest.activities.DLT` (malformed events immediately, other failures after 3 retries; while PostgreSQL is down the consumer waits and resumes instead)
- **Event Type Header:** `activity.completed`
- **Schema Version:** `1.0.0`
- **Trigger:** Emitted when a user finishes a workout online (`POST /activities/complete`) or flushes an offline workout (`POST /activities/sync`).
- **Client Retries:** Clients should generate `event_id` once per workout and resend the same value on every retry. A repeat of the same activity returns the original `202` response and is not published again; reusing an `event_id` for different activity data returns `409`. If `event_id` is omitted the server generates one, and a retry counts as a new activity.

#### Offline Sync
`POST /api/v1/activities/sync` takes up to 50 workouts and publishes one event for each accepted workout, oldest first:

```json
{"activities": [{
  "event_id": "550e8400-e29b-41d4-a716-446655440000",
  "squad_id": "987fcdeb-51a2-43d7-9012-345678901234",
  "activity_type": "RUN",
  "duration_seconds": 300,
  "occurred_at": "2026-12-10T12:30:00Z",
  "route": [[77.5946, 12.970, 0], [77.5946, 12.975, 150], [77.5946, 12.980, 300]]
}]}
```

- `route` holds 2 to 20,000 points as `[longitude, latitude, seconds since the start]`, in time order. The server calculates the distance from it and skips points that would need an impossible speed to reach. The route is stored but is not part of the event.
- `pauses` is optional and lists when the user paused, such as `[150]`, in the seconds of the route. These leave out paused time, as does `duration_seconds`. The way between the last point before a pause and the first one after it does not count. A loop that includes a pause claims areas only if the user resumed within 25 m of where they had paused.
- A workout without GPS sends `distance_meters` instead of `route`.
- A `STAIRS` workout sends `distance_meters: 0` and `floors_climbed`, which no other type may send. The server gives 5 XP a floor and refuses more than one floor every 3 seconds. Floors are not part of the event: `xp_earned / 5` gives them back.
- A workout with several activities sends `parts` instead of `activity_type`, and optionally `climbs`:

  ```json
  {"parts": [
     {"kind": "walk", "start": 0, "end": 200, "climbed_meters": 0, "descended_meters": 4.5},
     {"kind": "stairs", "start": 200, "end": 240, "climbed_meters": 12.8, "descended_meters": 0},
     {"kind": "cycle", "start": 240, "end": 340, "climbed_meters": 0, "descended_meters": 0}],
   "climbs": [{"kind": "stairs", "points": [[200, 0], [220, 6.4], [240, 12.8]]}]}
  ```

  - `kind` is `still`, `walk`, `run`, `cycle`, `vehicle`, `stairs` or `lift`. Times are in the seconds of the route. A climb's points are `[seconds, height in meters]`.
  - The server measures the distance of each part from the route. Way between parts counts as walked, and way in a vehicle does not count.
  - Walking and running earn 1 XP for every 10 m, cycling 1 XP for every 30 m and stairs 5 XP for every floor climbed. Standing still, lifts and vehicles earn nothing.
  - For claiming areas, a ride in a vehicle is treated like a pause.
  - The event has the `activity_type` that took longest of `WALK`, `RUN` and `CYCLING`, with the distance and XP of the whole workout.
- `event_id` is required. Sending a batch again is safe.
- The answer is `200` with one result per workout, in the order sent. `accepted` includes repeats. `rejected` gives a `reason`: `invalid`, `not_a_member` or `event_id_conflict`. One rejected workout does not affect the others.
- On any other status, the client keeps the whole batch and sends it again later.

#### JSON Payload Specification
| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `event_id` | `string (UUIDv4)` | Yes | Globally unique event ID used by consumer for deduplication (`processed_events`). |
| `schema_version` | `string` | Yes | Semantic version of contract (`"1.0.0"`). |
| `occurred_at` | `string (ISO-8601)` | Yes | UTC timestamp when the activity actually finished on the client device. |
| `user_id` | `string (UUIDv4)` | Yes | ID of the athlete who completed the activity, taken from the access token. |
| `squad_id` | `string (UUIDv4)` | Yes | Partition key. Squad receiving XP and leaderboard credit. |
| `activity_type` | `string (enum)` | Yes | One of: `RUN`, `WALK`, `CYCLING`, `HIIT`, `STAIRS`. |
| `distance_meters` | `number (float >= 0)` | Yes | Total distance covered in meters (`0.0` for stationary workouts). |
| `duration_seconds` | `integer (>= 1)` | Yes | Active workout duration in seconds. |
| `xp_earned` | `integer (>= 0)` | Yes | Base XP computed by the ingestion service, never sent by the client. |

#### Example Payload
```json
{
  "event_id": "550e8400-e29b-41d4-a716-446655440000",
  "schema_version": "1.0.0",
  "occurred_at": "2026-12-10T12:30:00Z",
  "user_id": "123e4567-e89b-12d3-a456-426614174001",
  "squad_id": "987fcdeb-51a2-43d7-9012-345678901234",
  "activity_type": "RUN",
  "distance_meters": 5240.5,
  "duration_seconds": 1680,
  "xp_earned": 524
}
```

---

### 2.2 `TerritoryClaimedEvent`
- **Topic:** `fitquest.territories`
- **DLT Topic:** `fitquest.territories.DLT`
- **Event Type Header:** `territory.claimed`
- **Schema Version:** `1.0.0`
- **Trigger:** Emitted once for each map area inside a loop of a synced GPS route. The areas are H3 hexagons at resolution 9.
- **Control:** The claim with the latest `occurred_at` controls the area, in whatever order events arrive.

#### JSON Payload Specification
| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `event_id` | `string (UUIDv4)` | Yes | Globally unique event ID for consumer idempotency. |
| `schema_version` | `string` | Yes | Semantic version of contract (`"1.0.0"`). |
| `occurred_at` | `string (ISO-8601)` | Yes | UTC timestamp when the territory loop was completed. |
| `user_id` | `string (UUIDv4)` | Yes | ID of the user who captured the territory. |
| `squad_id` | `string (UUIDv4)` | Yes | Partition key. Squad claiming ownership of the territory. |
| `territory_id` | `string` | Yes | `H3_` and the H3 cell (e.g., `H3_8928308280fffff`). |
| `polygon_coordinates` | `array<[lon, lat]>` | Yes | Outline of the area: closed GeoJSON-style coordinate ring (`minItems: 4`, `[longitude, latitude]`). |

#### Example Payload
```json
{
  "event_id": "7f9c24b1-3a12-4c89-9b11-8899aabbccdd",
  "schema_version": "1.0.0",
  "occurred_at": "2026-12-10T12:35:12Z",
  "user_id": "123e4567-e89b-12d3-a456-426614174001",
  "squad_id": "987fcdeb-51a2-43d7-9012-345678901234",
  "territory_id": "H3_8928308280fffff",
  "polygon_coordinates": [
    [72.5714, 23.0225],
    [72.5724, 23.0225],
    [72.5724, 23.0235],
    [72.5714, 23.0225]
  ]
}
```

---

### 2.3 `ChallengeCreatedEvent`
- **Topic:** `fitquest.challenges`
- **DLT Topic:** `fitquest.challenges.DLT`
- **Event Type Header:** `challenge.created`
- **Schema Version:** `1.0.0`
- **Trigger:** Emitted when a member starts a challenge (`POST /squads/{squadId}/challenges`). The client creates the `challenge_id` and resends the same one on every retry.

#### JSON Payload Specification
| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `event_id` | `string (UUIDv4)` | Yes | The `challenge_id`, which also makes the event idempotent. |
| `schema_version` | `string` | Yes | Semantic version of contract (`"1.0.0"`). |
| `occurred_at` | `string (ISO-8601)` | Yes | UTC timestamp when the challenge was created. |
| `user_id` | `string (UUIDv4)` | Yes | Member who created it. |
| `squad_id` | `string (UUIDv4)` | Yes | Partition key. Squad that takes part. |
| `title` | `string (1-50)` | Yes | Name shown to the squad. |
| `goal_type` | `string (enum)` | Yes | One of: `DISTANCE`, `XP`, `ACTIVITIES`. |
| `target` | `number (> 0)` | Yes | Metres for `DISTANCE`, otherwise a count. |
| `starts_at`, `ends_at` | `string (ISO-8601)` | Yes | Activities count from the start up to, but not including, the end. |

---

### 2.4 `MemberUpdatedEvent`
- **Topic:** `fitquest.members`
- **DLT Topic:** `fitquest.members.DLT`
- **Event Type Header:** `member.updated`
- **Schema Version:** `1.0.0`
- **Trigger:** Emitted when a user creates or joins a squad, and when a phone is registered or unregistered for alerts.
- **Meaning:** Holds everything the member has now and replaces all earlier events about them. An event older than the last one applied is ignored.

#### JSON Payload Specification
| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `event_id` | `string (UUIDv4)` | Yes | Globally unique event ID. |
| `schema_version` | `string` | Yes | Semantic version of contract (`"1.0.0"`). |
| `occurred_at` | `string (ISO-8601)` | Yes | UTC timestamp of the change. |
| `user_id` | `string (UUIDv4)` | Yes | Partition key. |
| `squads` | `array` | Yes | `squad_id` and `name` of every squad the member belongs to. |
| `device_tokens` | `array (string)` | Yes | Firebase tokens of the phones that receive the member's alerts. |
