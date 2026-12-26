# Week 6 Task Checklist

## Phase 1: Load Test Tooling
- [x] **T6.1.1:** Write the k6 scenario `load-tests/activities.js` with a fixed arrival rate.
- [x] **T6.1.2:** Write `load-tests/report.sql` to derive throughput, backlog, Kafka lag and end-to-end delay from stored timestamps.
- [x] **T6.1.3:** Write `load-tests/run.sh` to run each rate, wait for scoring to finish, check correctness and save the results.

## Phase 2: Measurements
- [x] **T6.2.1:** Measure the default settings at 50, 100, 200, 500 and 1,000 requests per second, three times each.
- [x] **T6.2.2:** Measure faster outbox settings at 100, 200 and 500 requests per second, three times each.
- [x] **T6.2.3:** Measure scoring throughput alone by catching up on a Kafka backlog, three times.
- [x] **T6.2.4:** Record the results, machine, settings and limits in `docs/benchmarks.md`.

## Phase 3: Architecture Documentation
- [x] **T6.3.1:** Write `ADR-001`.
- [x] **T6.3.2:** Draw data flow, partitioning and storage boundaries in `docs/architecture.md`.
- [x] **T6.3.3:** Check that every diagram renders.

## Phase 4: README & Checkpoint
- [x] **T6.4.1:** Write the root `README.md` and check its commands.
- [x] **T6.4.2:** Update `plans/README.md`.
- [x] **T6.4.3:** Open a pull request for review.
