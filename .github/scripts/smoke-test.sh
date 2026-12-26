#!/usr/bin/env bash
# Sign up on a running Compose stack, create a squad and submit one activity twice with
# the same event_id, then sync one offline workout twice. Check that each reaches the
# leaderboard (API -> Postgres -> Kafka -> scoring) once, and that neither service
# answers without a token.
set -euo pipefail

api=http://localhost:8000/api/v1
new_uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }
status() { curl -sS -o /dev/null -w '%{http_code}' "$@"; }
expect() { [ "$2" = "$3" ] || { echo "$1: expected $2, got $3" >&2; exit 1; }; }

token=$(curl -fsS "$api/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\": \"smoke-$(new_uuid)@example.com\", \"password\": \"smoke-test-password\",
       \"display_name\": \"Smoke test\"}" | jq -r .access_token)
auth="Authorization: Bearer $token"
squad_id=$(curl -fsS "$api/squads" -H "$auth" -H 'Content-Type: application/json' \
  -d '{"name": "Smoke test"}' | jq -r .id)
leaderboard="http://localhost:8080/api/v1/leaderboards/$squad_id"
payload=$(cat <<JSON
{"event_id": "$(new_uuid)", "squad_id": "$squad_id", "activity_type": "RUN",
 "distance_meters": 1000, "duration_seconds": 300, "occurred_at": "2026-12-20T10:00:00Z"}
JSON
)

offline=$(cat <<JSON
{"activities": [{"event_id": "$(new_uuid)", "squad_id": "$squad_id",
 "activity_type": "RUN", "duration_seconds": 300, "occurred_at": "2026-12-19T10:00:00Z",
 "route": [[77.5946, 12.970, 0], [77.5946, 12.975, 150], [77.5946, 12.980, 300]]}]}
JSON
)

expect "Submitting without a token" 401 \
  "$(status "$api/activities/complete" -H 'Content-Type: application/json' -d "$payload")"
expect "Reading a leaderboard without a token" 401 "$(status "$leaderboard")"

for _ in 1 2; do
  curl -fsS -H "$auth" -H 'Content-Type: application/json' -d "$payload" \
    "$api/activities/complete"
  echo
  curl -fsS -H "$auth" -H 'Content-Type: application/json' -d "$offline" \
    "$api/activities/sync" | jq -ce '.results[0] | select(.status == "accepted")'
done

for _ in $(seq 30); do
  curl -fsS -H "$auth" "$leaderboard" 2>/dev/null |
    jq -e '.total_activities == 2' >/dev/null && break
  sleep 1
done
sleep 3 # Allow time for a wrongly published duplicate to be scored too.
board=$(curl -fsS -H "$auth" "$leaderboard")
echo "$board"
jq -e '.total_xp == 211 and .total_activities == 2' <<<"$board" >/dev/null ||
  { echo "Expected both activities to be scored exactly once" >&2; exit 1; }
