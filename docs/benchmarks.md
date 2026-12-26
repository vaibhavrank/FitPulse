# Load Test Results

Two sets of results: the current code, which has login and publishes in batches from several API processes, and the Week 6 baseline before that change.

## Current Results

Measured on 2026-12-26, with login, three API processes and the default outbox settings. Each figure is the median of three 20-second runs, saved in [`load-tests/results/step-2.json`](../load-tests/results/step-2.json).

| Requested per second | Accepted per second | API p50 | API p99 | Published per second | Outbox backlog | Kafka lag | Delay to score, p50 | Delay to score, p99 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 200 | 200 | 3 ms | 11 ms | 206 | 199 | 193 | 0.5 s | 1.0 s |
| 500 | 488 | 52 ms | 994 ms | 495 | 542 | 450 | 0.7 s | 1.3 s |
| 1,000 | 502 | 969 ms | 1,720 ms | 493 | 641 | 542 | 0.8 s | 1.4 s |

- **The limit is about 490–500 per second,** at the edge of the roadmap's 500–1,000 target. At 500 the three runs accepted 468, 491 and 488 per second.
- **Scores no longer fall behind.** Every stage keeps up with what the API accepts, so 99% of scores arrive within about 2 seconds even under overload.
- **Nothing was lost or counted twice** in 71,822 accepted activities.
- **The old code on the same machine,** which also had no login, accepted 322 and published 73 per second at 500 requested (one run). This machine is somewhat faster than the one used for the baseline below, so compare with these numbers.
- **Login costs some speed.** Before it was merged, batch publishing accepted 500 per second at 500 requested and 602 at 1,000. Each request now also has its token and squad membership checked.
- **Kafka outage:** with Kafka frozen for 12 seconds at 200 requests per second (measured before login was merged), all 6,001 activities were scored once and each squad's events stayed in order.

The load generator, database, Kafka and both services share 4 CPU cores. More speed would probably need more hardware, which has not been tested.

## Week 6 Baseline

Measured on 2026-12-26 at commit `396227c`. Every number comes from the runs saved in [`load-tests/results/week-6.json`](../load-tests/results/week-6.json).

### Summary

- **The roadmap's target of 500–1,000 requests per second is not met on this machine.** The API accepted about 230 per second. At or below 200 it answered every request, with a median p99 of at most 21 ms at the default settings.
- **The outbox worker is the bottleneck.** With default settings it published about 78 events per second. Above that rate, scores fall further behind for as long as the load lasts.
- **Two settings raise the outbox to about 197 events per second** without code changes, at the cost of slower API responses at that rate.
- **Nothing was lost or counted twice.** All 94,144 accepted activities were scored exactly once, including under overload, and the dead letter topic stayed empty.

```mermaid
%%{init: {"themeVariables": {"xyChart": {"plotColorPalette": "#3b76c4"}}}}%%
xychart-beta
    title "Highest median rate measured at each stage"
    x-axis ["Outbox, default", "Outbox, faster", "API", "Scoring alone"]
    y-axis "events per second" 0 --> 300
    bar [78, 197, 233, 287]
```

### Results

Each figure is the median of three 20-second runs. "Delay to score" is the time from storing an activity to scoring it, and "backlog" is the most events waiting at once.

#### Default settings

Outbox polls every 1 second, up to 100 events at a time.

| Requested per second | Accepted per second | API p50 | API p99 | Published per second | Outbox backlog | Kafka lag | Delay to score, p50 | Delay to score, p99 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 50 | 6 ms | 11 ms | 50 | 60 | 16 | 0.7 s | 1.2 s |
| 100 | 100 | 5 ms | 10 ms | 78 | 555 | 36 | 3.8 s | 6.5 s |
| 200 | 200 | 4 ms | 21 ms | 78 | 2,670 | 23 | 17.6 s | 31.7 s |
| 500 | 233 | 2.1 s | 4.3 s | 64 | 4,619 | 25 | 36.1 s | 54.8 s |
| 1,000 | 226 | 2.2 s | 4.6 s | 65 | 4,549 | 22 | 36.1 s | 53.7 s |

From 100 per second upwards, the delays depend on how long the load lasts: a longer run would show longer delays.

At 500 and 1,000 the load generator reached its limit of 500 open connections, all waiting on the API, and could not send the rest. The API returned no errors; it became slow.

#### Faster outbox settings

`OUTBOX_POLL_INTERVAL_SECONDS=0.05` and `OUTBOX_BATCH_SIZE=500`.

| Requested per second | Accepted per second | API p50 | API p99 | Published per second | Outbox backlog | Kafka lag | Delay to score, p50 | Delay to score, p99 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 100 | 5 ms | 9 ms | 100 | 13 | 3 | 0.1 s | 0.1 s |
| 200 | 200 | 8 ms | 82 ms | 197 | 157 | 4 | 0.5 s | 0.8 s |
| 500 | 224 | 2.2 s | 4.3 s | 163 | 4,435 | 70 | 13.9 s | 19.6 s |

#### Scoring service alone

Scoring was stopped while about 4,000 events were published, then started. It worked through them at **287 events per second** (285–289 across three runs) on one consumer thread. In the runs above it kept up with everything the outbox published, which is why Kafka lag stayed low.

#### Variation between runs

Rates stayed within about 10% of each other, apart from one run at 500 requests per second that accepted 203 per second instead of about 233. The p99 varied more: at 200 requests per second with default settings, the three runs gave 15, 21 and 136 ms. The saved results hold every run.

### Why It Behaved This Way

- **Outbox:** The worker publishes one event at a time. It waits for Kafka to confirm each one, then commits it to PostgreSQL before starting the next. With default settings it also sleeps for a second after every batch of 100.
- **API:** The service is one Python process. In a separate 500 requests per second run it used about 1.2 CPU cores while the machine was more than half idle. That points to Python's one-thread-at-a-time limit rather than the hardware. The outbox worker shares the process, so the two compete.

## Test Conditions

| | |
| :--- | :--- |
| Machine | Cloud VM, 4 vCPU Intel Xeon, 16 GB memory: 2.30 GHz for the current results, 2.10 GHz for the baseline |
| Software | Docker Compose stack from this repository, one container per service; k6 2.4.0 |
| Load | 200 squads of 10 members, chosen at random; fixed arrival rate for 20 seconds, after a 10-second warm-up before each set |
| Not measured | Leaderboard reads, long runs, retries from clients |

- The load generator, database, Kafka and both services shared the same 4 vCPUs. Separate machines would give different numbers.
- These are short runs that show where the limits are. They do not prove stability over hours.
- Kafka lag is counted from stored timestamps as events published but not yet scored.

## Run It Yourself

You need Docker, `jq` and a running stack (`docker compose up -d --build --wait ingestion-fastapi scoring-springboot`).

```bash
# NAME, then one or more arrival rates per second
DURATION=20s load-tests/run.sh default 50 100 200 500 1000

# A different number of API processes
INGESTION_PROCESSES=1 docker compose up -d --wait ingestion-fastapi
DURATION=20s load-tests/run.sh one-process 200 500

# Scoring alone: stops the scoring service during the load, then restarts it
SCORING_CATCH_UP=1 DURATION=20s load-tests/run.sh catch-up 200
```

Each run waits until every activity is scored, checks the totals and writes a JSON file to `load-tests/results/`. Overloaded runs take a few minutes to finish. The script adds test squads to your local database and does not remove them.
