// k6 scenario: concurrent activity completions at a fixed arrival rate.
// Run it through run.sh, which also measures the outbox, Kafka and scoring stages.
import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const RATE = Number(__ENV.RATE || 100);
const SQUADS = Number(__ENV.SQUADS || 200);
const MEMBERS = Number(__ENV.MEMBERS || 10);
const API = `${__ENV.BASE_URL || 'http://localhost:8000'}/api/v1`;
const setupTime = new Trend('setup_ms');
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
  // Ask for metrics of the load alone, without the requests that setup() sends.
  thresholds: {
    'http_req_duration{scenario:activities}': ['max>=0'],
    'http_reqs{scenario:activities}': ['count>=0'],
  },
  setupTimeout: '3m',
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
};

function post(path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = http.post(`${API}${path}`, JSON.stringify(body), { headers });
  if (response.status >= 300) throw new Error(`${path}: ${response.status} ${response.body}`);
  return response.json();
}

// Every member joins every squad, so few accounts give SQUADS x MEMBERS combinations.
export function setup() {
  const start = Date.now();
  const tokens = Array.from({ length: MEMBERS }, () =>
    post('/auth/register', {
      email: `load-${crypto.randomUUID()}@example.com`,
      password: crypto.randomUUID(),
      display_name: 'Load test',
    }).access_token);
  const squads = Array.from({ length: SQUADS }, () => {
    const squad = post('/squads', { name: 'Load test' }, tokens[0]);
    tokens.slice(1).forEach((token) =>
      post('/squads/join', { invite_code: squad.invite_code }, token));
    return squad.id;
  });
  setupTime.add(Date.now() - start);
  return { tokens, squads };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export default function ({ tokens, squads }) {
  const duration = 60 + Math.floor(Math.random() * 3600);
  const body = {
    event_id: crypto.randomUUID(),
    squad_id: pick(squads),
    activity_type: pick(TYPES),
    distance_meters: Math.round(Math.random() * 3 * duration),
    duration_seconds: duration,
    occurred_at: new Date().toISOString(),
  };
  const response = http.post(`${API}/activities/complete`, JSON.stringify(body), {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${pick(tokens)}`,
      'X-Correlation-Id': __ENV.RUN_ID || 'loadtest',
    },
  });
  check(response, { 'status is 202': (r) => r.status === 202 });
}

export function handleSummary({ metrics, state }) {
  const duration = metrics['http_req_duration{scenario:activities}'].values;
  const requests = metrics['http_reqs{scenario:activities}'].values.count;
  const summary = {
    target_rps: RATE,
    requests,
    achieved_rps: requests / ((state.testRunDurationMs - metrics.setup_ms.values.max) / 1000),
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
