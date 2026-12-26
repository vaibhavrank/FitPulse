# FitQuest Plans & Task Checklists

Central directory for the 8-week roadmap, weekly implementation plans, and actionable task checklists.

## Roadmap & Weekly Plans

| Scope | Plan | Task Checklist | Codebase Status |
| :--- | :--- | :--- | :--- |
| **Master Roadmap (Weeks 1–8)** | [Project 3 Plan PDF](./Project%203%20Plan-%20Polyglot%20Event-Driven%20Microservice%20(FastAPI%20-%20Java%20Spring%20Boot%20-%20Kafka).pdf) | — | Reference roadmap |
| **Week 1:** Contracts, Schemas & Docker Infra | [week_1_implementation_plan.md](./week-1/week_1_implementation_plan.md) | [week_1_actionable_task_checklist.md](./week-1/week_1_actionable_task_checklist.md) | Core artifacts in place (`contracts/`, `docs/`, `infra/`, `docker-compose.yml`) |
| **Week 2:** FastAPI Ingestion & Transactional Outbox | [week_2_implementation_plan.md](./week-2/week_2_implementation_plan.md) | [week_2_actionable_task_checklist.md](./week-2/week_2_actionable_task_checklist.md) | Implemented in `services/ingestion-fastapi/` (17 unit/API tests passing) |
| **Week 3:** Spring Boot Consumer & Idempotent Scoring | [week_3_implementation_plan.md](./week-3/week_3_implementation_plan.md) | [week_3_actionable_task_checklist.md](./week-3/week_3_actionable_task_checklist.md) | Implemented in `services/scoring-springboot/` (24 tests passing, Docker E2E & replay verified) |
| **Week 4:** Fault Tolerance, DLT & Backpressure | [week_4_implementation_plan.md](./week-4/week_4_implementation_plan.md) | [week_4_actionable_task_checklist.md](./week-4/week_4_actionable_task_checklist.md) | Planned |
| **Week 5+:** Testcontainers CI, Load Testing & Mobile | — | — | Upcoming roadmap phases |
