#!/usr/bin/env bash
# Submit one activity twice with the same event_id to a running Compose stack and
# check that it reaches the leaderboard (API -> Postgres -> Kafka -> scoring) once.
set -euo pipefail

new_uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }

squad_id=$(new_uuid)
payload=$(cat <<JSON
{"event_id": "$(new_uuid)", "user_id": "$(new_uuid)", "squad_id": "$squad_id",
 "activity_type": "RUN", "distance_meters": 1000, "duration_seconds": 300,
 "xp_earned": 100, "occurred_at": "2026-12-20T10:00:00Z"}
JSON
)

for _ in 1 2; do
  curl -fsS -H 'Content-Type: application/json' -d "$payload" \
    http://localhost:8000/api/v1/activities/complete
  echo
done

for _ in $(seq 30); do
  curl -fsS "http://localhost:8080/api/v1/leaderboards/$squad_id" >/dev/null 2>&1 && break
  sleep 1
done
sleep 3 # Allow time for a wrongly published duplicate to be scored too.
board=$(curl -fsS "http://localhost:8080/api/v1/leaderboards/$squad_id")
echo "$board"
jq -e '.total_xp == 100 and .total_activities == 1' <<<"$board" >/dev/null ||
  { echo "Expected the activity to be scored exactly once" >&2; exit 1; }
