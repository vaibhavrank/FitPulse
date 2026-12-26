# Step 3 Implementation Plan: Offline Sync

## 1. Objective
Accept several workouts finished offline in one request, with their GPS routes, and count each one once. Part of the [plan for the remaining work](../remaining_work_plan.md).

## 2. Design Decisions
1. **Each workout has its own result.** Workouts are validated and committed one at a time, so a bad one cannot block the queue on a phone.
2. **`event_id` is required.** The phone creates it when the workout ends, so a batch can be sent again after a lost answer.
3. **The server measures the route.** It adds up the distance between points and skips GPS jumps. XP and the speed limits then use that distance.
4. **Compact points instead of compression.** `[longitude, latitude, seconds]` keeps an hour at one point per second to about 100 KB. Accepting gzip would need protection against small requests that expand to huge ones.
5. **Oldest first.** Events are published in the order the workouts happened, so a synced series of days builds a streak.
6. **Routes stay in the ingestion service.** The Kafka event is unchanged. Territories (step 5) will read the stored routes there.

## 3. Known Limits
- A workout older than the squad's latest activity earns XP but does not repair the streak. This is how the scoring service already treated late events.
- A client can still send an invented route, or a distance without a route.
- There is no limit on the size of a request before it is read.

## 4. Exit Criteria
- [x] Sending the same batch twice, or at the same time, counts each workout once.
- [x] A rejected workout does not affect the others in its batch.
- [x] The end-to-end check syncs a route and finds its XP on the leaderboard.
