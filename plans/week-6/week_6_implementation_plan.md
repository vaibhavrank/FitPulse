# Week 6 Implementation Plan: Load Testing, Architecture Records & Repository Documentation

## 1. Objective
Measure how the pipeline behaves under concurrent activity submissions, record why it is built the way it is, and give the repository a README that lets a newcomer run and understand it.

## 2. Architectural Decisions for Week 6
1. **k6 with a fixed arrival rate:** Requests arrive on schedule even when the API slows down, as they would from real clients. A fixed number of looping users would slow down with the API and hide the overload. Requests k6 could not send are reported as dropped.
2. **Metrics come from stored timestamps:** `raw_activities.created_at`, `outbox_events.published_at` and `processed_events.processed_at` already record when each event passed each stage. `load-tests/report.sql` derives throughput, backlog and end-to-end delay from them after the run, so no monitoring load is added during it.
3. **Every run checks correctness:** A run fails if an accepted activity is missing or if leaderboard totals differ from the number stored.
4. **Scoring is also measured alone:** The outbox is slower than the consumer, so a normal run never shows the consumer's limit. The catch-up mode stops scoring during the load, then times it working through the Kafka backlog.
5. **Measure, do not tune:** Week 6 changes no service code. Two existing outbox settings are varied to show what configuration alone gains. Further fixes are listed in `docs/benchmarks.md`.
6. **Mermaid diagrams:** Diagrams are text in Markdown, so they render on GitHub and are reviewed like code.

## 3. Target Files
```text
README.md                          # New: overview, quick start, tests, documentation index
docs/
├── architecture.md                # New: data flow, partitioning, storage boundaries, failure behaviour
├── benchmarks.md                  # New: measured results, machine, settings, limits
└── adr/ADR-001-event-driven-polyglot-architecture.md
load-tests/
├── activities.js                  # New: k6 scenario
├── report.sql                     # New: pipeline metrics for one run
├── run.sh                         # New: runs the scenario, waits for scoring, checks and saves results
└── results/                       # New: raw JSON behind docs/benchmarks.md
```

## 4. Dependencies
Measurements use the consumer that pauses during PostgreSQL outages (pull request 3, included in pull request 2), so that a database interruption cannot divert events to the DLT during a run.

## 5. Out of Scope
- Changing the outbox worker or running several API processes.
- Running load tests in CI, where shared runners make timings unreliable.
- Load testing the leaderboard read APIs.

## 6. Week 6 Exit Criteria (Definition of Done)
- [ ] Load tests cover the roadmap's 500–1,000 requests per second and report p99 response time, Kafka lag and scoring throughput.
- [ ] ADR-001 covers Kafka against RabbitMQ and REST, the idempotent consumer against 2PC, and the cost of two languages.
- [ ] Diagrams show data flow, partitioning and storage boundaries.
- [ ] The README covers running, testing and benchmarking the project locally.
