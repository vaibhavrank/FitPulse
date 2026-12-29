# FitQuest Plans & Task Checklists

Central directory for the 8-week roadmap, weekly implementation plans, and actionable task checklists.

## Roadmap & Weekly Plans

| Scope | Plan | Task Checklist | Codebase Status |
| :--- | :--- | :--- | :--- |
| **Master Roadmap (Weeks 1–8)** | [Project 3 Plan PDF](./Project%203%20Plan-%20Polyglot%20Event-Driven%20Microservice%20(FastAPI%20-%20Java%20Spring%20Boot%20-%20Kafka).pdf) | — | Reference roadmap |
| **Week 1:** Contracts, Schemas & Docker Infra | [week_1_implementation_plan.md](./week-1/week_1_implementation_plan.md) | [week_1_actionable_task_checklist.md](./week-1/week_1_actionable_task_checklist.md) | Core artifacts in place (`contracts/`, `docs/`, `infra/`, `docker-compose.yml`) |
| **Week 2:** FastAPI Ingestion & Transactional Outbox | [week_2_implementation_plan.md](./week-2/week_2_implementation_plan.md) | [week_2_actionable_task_checklist.md](./week-2/week_2_actionable_task_checklist.md) | Implemented in `services/ingestion-fastapi/` |
| **Week 3:** Spring Boot Consumer & Idempotent Scoring | [week_3_implementation_plan.md](./week-3/week_3_implementation_plan.md) | [week_3_actionable_task_checklist.md](./week-3/week_3_actionable_task_checklist.md) | Implemented in `services/scoring-springboot/` (Docker E2E & replay verified) |
| **Week 4:** Fault Tolerance, DLT & Backpressure | [week_4_implementation_plan.md](./week-4/week_4_implementation_plan.md) | [week_4_actionable_task_checklist.md](./week-4/week_4_actionable_task_checklist.md) | Implemented; fault injection verified on the live Docker stack |
| **Week 5:** Testcontainers & CI Pipeline | [week_5_implementation_plan.md](./week-5/week_5_implementation_plan.md) | [week_5_actionable_task_checklist.md](./week-5/week_5_actionable_task_checklist.md) | Implemented (`.github/workflows/ci.yml`, `ScoringPipelineIT`, `test_postgres_integration.py`) |
| **Week 6:** Load Testing & Documentation | [week_6_implementation_plan.md](./week-6/week_6_implementation_plan.md) | [week_6_actionable_task_checklist.md](./week-6/week_6_actionable_task_checklist.md) | Implemented (`load-tests/`, `docs/architecture.md`, `docs/adr/`, `docs/benchmarks.md`, `README.md`) |
| **Remaining work, in order** | [remaining_work_plan.md](./remaining_work_plan.md) | — | Covers Weeks 7 and 8, plus login, speed, territories and challenges |
| **Step 1:** Login, Squads & Server-Side XP | [implementation_plan.md](./step-1-login/implementation_plan.md) | [task_checklist.md](./step-1-login/task_checklist.md) | Implemented |
| **Step 3:** Offline Sync | [implementation_plan.md](./step-3-offline-sync/implementation_plan.md) | — | Implemented |
| **Step 4:** Android App | [implementation_plan.md](./step-4-android-app/implementation_plan.md) | — | Implemented in `mobile/`; no real workout recorded yet |
| **Step 5:** Territories | [implementation_plan.md](./step-5-territories/implementation_plan.md) | — | Implemented |
| **Step 6:** Challenges | [implementation_plan.md](./step-6-challenges/implementation_plan.md) | — | Implemented |
| **Step 7:** Push Notifications | [implementation_plan.md](./step-7-push-notifications/implementation_plan.md) | — | Implemented; needs a Firebase project to send real alerts |
| **Step 8:** Release | [Install it](../mobile/README.md#install-it) | — | GitHub builds an installable APK; a private signing key is needed before sharing it |
| **Steps 9–27:** Replay, daily features and themes | [experience_plan.md](./experience_plan.md) | [Checklist](./experience_plan.md#checklist-of-all-items) | Planned; waits for the choice of themes |
