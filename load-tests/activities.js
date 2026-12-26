// k6 scenario: concurrent activity completions at a fixed arrival rate.
// Run it through run.sh, which also measures the outbox, Kafka and scoring stages.
import http from 'k6/http';
import { check } from 'k6';

const RATE = Number(__ENV.RATE || 100);
const SQUADS = Number(__ENV.SQUADS || 200);
const MEMBERS = Number(__ENV.MEMBERS || 10);
const URL = `${__ENV.BASE_URL || 'http://localhost:8000'}/api/v1/activities/complete`;
const TYPES = ['RUN', 'WALK', 'CYCLING', 'HIIT'];

export const options = {
  scenarios: {
    activities: {
      // Open model: requests keep arriving on schedule when the API slows down.
      // What k6 could not send is reported as dropped_iterations.
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: __ENV.DURATION || '30s',
      // One connection per request/s keeps each one busier than Uvicorn's 5-second
      // keep-alive limit; otherwise k6 can reuse a connection the API is closing.
      preAllocatedVUs: Math.min(RATE, 500),
    },
  },
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const uuids = (count) => Array.from({ length: count }, () => crypto.randomUUID());
  return { squads: uuids(SQUADS).map((id) => ({ id, members: uuids(MEMBERS) })) };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export default function ({ squads }) {
  const squad = pick(squads);
  const body = {
    event_id: crypto.randomUUID(),
    user_id: pick(squad.members),
    squad_id: squad.id,
    activity_type: pick(TYPES),
    distance_meters: Math.round(Math.random() * 10000),
    duration_seconds: 60 + Math.floor(Math.random() * 3600),
    xp_earned: 100,
    occurred_at: new Date().toISOString(),
  };
  const response = http.post(URL, JSON.stringify(body), {
    headers: {
      'Content-Type': 'application/json',
      'X-Correlation-Id': __ENV.RUN_ID || 'loadtest',
    },
  });
  check(response, { 'status is 202': (r) => r.status === 202 });
}

export function handleSummary({ metrics, state }) {
  const duration = metrics.http_req_duration.values;
  const requests = metrics.http_reqs.values.count;
  const summary = {
    target_rps: RATE,
    requests,
    achieved_rps: requests / (state.testRunDurationMs / 1000),
    accepted: metrics.checks ? metrics.checks.values.passes : 0,
    dropped: metrics.dropped_iterations ? metrics.dropped_iterations.values.count : 0,
    latency_ms: {
      p50: duration.med,
      p95: duration['p(95)'],
      p99: duration['p(99)'],
      max: duration.max,
    },
  };
  return { stdout: `K6_SUMMARY ${JSON.stringify(summary)}\n` };
}
