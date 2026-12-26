#!/usr/bin/env bash
# Load test the running Compose stack and write one JSON result per arrival rate.
#
#   load-tests/run.sh NAME RATE [RATE...]
#
# DURATION=30s         length of each load phase
# DRAIN_TIMEOUT=600    seconds to wait for every stored event to be scored
# SCORING_CATCH_UP=1   stop the scoring service during the load, then start it, to
#                      measure how fast it works through a Kafka backlog on its own
#
# It adds activities for new, random squads to the local database and deletes nothing.
set -euo pipefail
cd "$(dirname "$0")/.."

name=${1:?usage: load-tests/run.sh NAME RATE [RATE...]}
shift
[ $# -gt 0 ] || { echo "Give at least one arrival rate" >&2; exit 1; }
duration=${DURATION:-30s}
drain_timeout=${DRAIN_TIMEOUT:-600}
catch_up=$([ -n "${SCORING_CATCH_UP:-}" ] && echo true || echo false)
k6_image=grafana/k6:2.4.0

sql() { docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qAt '"${1:-}"; }
# Count a run's events that have not reached the given stage yet.
remaining() {
  sql <<SQL
SELECT count(*) FROM ingestion.raw_activities a
JOIN ingestion.outbox_events o ON o.aggregate_id = a.id
LEFT JOIN scoring.processed_events p ON p.event_id = a.event_id
WHERE a.correlation_id = '$run_id' AND $1 IS NULL;
SQL
}
wait_until_none_remain() {
  local deadline=$((SECONDS + drain_timeout))
  while [ "$(remaining "$1")" -gt 0 ]; do
    [ $SECONDS -lt $deadline ] || { echo "Timed out waiting for $1" >&2; return 1; }
    sleep 3
  done
}
load() {
  docker run --rm -i --network fitquest-polyglot_fitquest-net \
    -e BASE_URL=http://ingestion-fastapi:8000 -e RATE="$1" -e DURATION="$2" -e RUN_ID="$run_id" \
    "$k6_image" run -q - <load-tests/activities.js | sed -n 's/^K6_SUMMARY //p'
}

settings=$(docker compose exec -T ingestion-fastapi python -c '
import json, os
print(json.dumps({k.lower(): os.environ[k] for k in
                  ("OUTBOX_POLL_INTERVAL_SECONDS", "OUTBOX_BATCH_SIZE", "WEB_CONCURRENCY")}))')
machine=$(jq -n --arg cpu "$(sed -n 's/^model name.*: //p' /proc/cpuinfo | head -1)" \
  --argjson cores "$(docker info -f '{{.NCPU}}')" \
  --argjson bytes "$(docker info -f '{{.MemTotal}}')" \
  '{cpu: $cpu, cores: $cores, memory_gib: ($bytes / 1073741824 | round)}')

echo "Warming up..."
run_id="warmup-$(date +%s)"
load 50 10s >/dev/null
wait_until_none_remain p.processed_at

for rate in "$@"; do
  run_id="$name-$rate-$(date +%s)"
  echo "== $run_id: $rate requests/s for $duration"
  ! $catch_up || docker compose stop scoring-springboot
  k6=$(load "$rate" "$duration")
  if $catch_up; then
    wait_until_none_remain o.published_at
    docker compose start scoring-springboot
  fi
  drained=true
  wait_until_none_remain p.processed_at || drained=false
  pipeline=$(sql "-v run_id=$run_id" <load-tests/report.sql)
  jq -n --arg run_id "$run_id" --arg commit "$(git rev-parse --short HEAD)" \
    --arg duration "$duration" --argjson catch_up "$catch_up" \
    --argjson drained $drained --argjson settings "$settings" --argjson machine "$machine" \
    --argjson k6 "$k6" --argjson pipeline "$pipeline" \
    '{$run_id, $commit, $duration, scoring_catch_up: $catch_up, $drained,
      $settings, $machine, $k6, $pipeline}' | tee "load-tests/results/$run_id.json"
  jq -e '.drained and .pipeline.stored >= .k6.accepted
         and .pipeline.leaderboard_activities == .pipeline.stored' \
    "load-tests/results/$run_id.json" >/dev/null ||
    { echo "Accepted activities were lost, double-counted or still queued" >&2; exit 1; }
done
