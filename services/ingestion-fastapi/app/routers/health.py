"""Service health and dependency connectivity probe."""

from typing import Literal

from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import text

from app.db import check_database_connectivity

router = APIRouter(tags=["health"])


class HealthChecks(BaseModel):
    """Dependency status breakdown for health reporting."""

    postgres: Literal["up", "down"]
    kafka: Literal["up", "down"]
    outbox_worker: Literal["running", "stopped"]


class HealthResponse(BaseModel):
    """Top-level health probe response."""

    status: Literal["ok", "degraded"]
    service: str = "ingestion-fastapi"
    checks: HealthChecks


def _is_postgres_up(request: Request) -> bool:
    factory = getattr(request.app.state, "session_factory", None)
    if factory is None:
        return check_database_connectivity()
    try:
        with factory() as session:
            session.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


@router.get("/health", response_model=HealthResponse)
def health_check(request: Request, response: Response) -> HealthResponse:
    """Report service, PostgreSQL, Kafka, and outbox worker status."""
    postgres_up = _is_postgres_up(request)

    producer = getattr(request.app.state, "producer", None)
    kafka_up = bool(producer is not None and producer.check_connectivity())

    worker = getattr(request.app.state, "outbox_worker", None)
    worker_running = bool(worker is not None and worker.is_running)

    overall_ok = postgres_up and kafka_up
    if not overall_ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    return HealthResponse(
        status="ok" if overall_ok else "degraded",
        checks=HealthChecks(
            postgres="up" if postgres_up else "down",
            kafka="up" if kafka_up else "down",
            outbox_worker="running" if worker_running else "stopped",
        ),
    )
