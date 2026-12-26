# ADR-001: Event-Driven Python and Java Services on Kafka

- **Status:** Accepted
- **Date:** 2026-12-26 (records decisions made in Weeks 1–5)

## Context

In the original FitQuest API, submitting an activity also calculated XP, streaks and squad leaderboards inside the same request. The [roadmap](../../plans/README.md) identifies the risk: at peak times, slow aggregation holds connections open, delays mobile clients and spreads failures to unrelated features.

The replacement has to:

1. accept activities quickly, whatever the state of scoring;
2. never lose an accepted activity or count it twice;
3. apply each squad's activities in order, because streaks depend on it;
4. allow scoring to be re-run after a fault.

## Decision 1: Kafka between ingestion and scoring

| Option | For | Against |
| :--- | :--- | :--- |
| **Kafka (chosen)** | Order per `squad_id` through partition keys. Events stay available after being read, so they can be replayed. A slow consumer builds up lag instead of slowing the API. | Heaviest to run. Parallelism is limited by the partition count. No built-in dead-letter routing for consumer groups; Spring Kafka provides it here. |
| RabbitMQ | Lighter, with built-in dead-lettering and flexible routing. [Streams and super streams](https://www.rabbitmq.com/docs/4.3/compare/kafka) add replay and partitioned ordering. | Classic and quorum queues remove messages once acknowledged, so replay needs streams. With streams, the main advantage over Kafka here is smaller. |
| Synchronous REST | Simplest. The score is ready when the request returns. | Ingestion would fail or slow down whenever scoring does, which is the problem being solved. |

RabbitMQ would also have worked at this project's size. Kafka was chosen because ordering by key and replay are its default behaviour, and because learning it is a stated goal of the roadmap.

## Decision 2: Transactional outbox and idempotent consumer, not distributed transactions

Accepting an activity touches PostgreSQL and Kafka, and scoring it touches Kafka and PostgreSQL. Either pair can fail halfway.

| Option | For | Against |
| :--- | :--- | :--- |
| **Outbox + `processed_events` (chosen)** | Uses only local PostgreSQL transactions. The API works while Kafka is down. Redelivery at any point is harmless. | Events can be delivered more than once. The outbox adds writes, a polling delay and tables that grow until cleaned up. |
| Two-phase commit (2PC) | One atomic commit across systems. | Kafka 3.7 cannot take part in an external (XA) transaction. Participants also hold locks while waiting for the coordinator, tying ingestion to the availability of every system. |
| Kafka transactions | Exactly-once between Kafka topics. | They do not cover the PostgreSQL writes, so deduplication would still be needed. |

How it works:

- The API writes `raw_activities` and `outbox_events` in one transaction. A worker publishes the outbox to Kafka.
- The consumer updates the leaderboard and inserts `event_id` into `processed_events` in one transaction. An `event_id` already present is skipped.
- Clients can send their own `event_id`, which extends the same protection to HTTP retries.

## Decision 3: Python for ingestion, Java for scoring

| | For | Against |
| :--- | :--- | :--- |
| **Python / FastAPI** at the edge | Request validation in little code; reuses the original FitQuest code and skills. | One Python process uses about one CPU core, so scaling means more processes. |
| **Java 21 / Spring Boot** for scoring | Spring Kafka supplies retries, backoff, dead-lettering and offset handling. Static types suit the scoring rules. | Slower to start and uses more memory than the Python service. |
| **Both together** | Each service can be changed, deployed and scaled separately. Practises both ecosystems, a goal of the roadmap. | Two build tools, two test suites and two dependency sets. The event contract is written twice and must be kept in step. |

For a small team with no such learning goal, one language would be cheaper. The split between ingestion and scoring gives the architectural benefit; the second language is mostly a skills and tooling choice.

## Consequences

- **Scores are eventually consistent.** Clients must not expect the leaderboard to include an activity the moment it is accepted.
- **Bottlenecks move instead of disappearing.** Overload shows up as a backlog in the outbox or in Kafka, not as lost activities. The [benchmarks](../benchmarks.md) show how much each stage can take.
- **One outbox worker publishes at a time.** Every API process runs a worker, and two publishing at once could send a squad's events out of order. A PostgreSQL advisory lock gives them turns, so the API can run in several processes, but publishing itself does not get faster with more of them.
- **One PostgreSQL instance is shared.** Schemas keep ownership apart, but an outage stops both services. During one the consumer waits instead of dead-lettering valid events (see [architecture.md](../architecture.md#what-happens-when-something-fails)).
- **Tables grow without limit.** Published outbox rows and `processed_events` need a retention policy. Rows in `processed_events` must outlive any event that could still be replayed.

## Revisit If

- sustained traffic goes beyond the measured outbox rate;
- a third service needs these events, which would justify a schema registry;
- the learning goal no longer applies and one language would halve the maintenance.
