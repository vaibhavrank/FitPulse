"""Ingestion endpoints for completed physical activities."""

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Request, Response, status
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import session_scope
from app.models import OutboxEvent, OutboxStatus, RawActivity
from app.schemas import (
    ActivityAcceptedResponse,
    ActivityCompletedEvent,
    ActivityCompleteRequest,
)

router = APIRouter(prefix="/api/v1/activities", tags=["activities"])


def get_db_session(request: Request) -> Iterator[Session]:
    """Yield a transactional SQLAlchemy session bound to app state."""
    factory = getattr(request.app.state, "session_factory", None)
    with session_scope(factory) as session:
        yield session


def get_app_settings(request: Request) -> Settings:
    """Resolve Settings from app state with fallback to cached settings."""
    app_settings = getattr(request.app.state, "settings", None)
    if isinstance(app_settings, Settings):
        return app_settings
    return get_settings()


@router.post(
    "/complete",
    response_model=ActivityAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def complete_activity(
    payload: ActivityCompleteRequest,
    response: Response,
    db: Annotated[Session, Depends(get_db_session)],
    settings: Annotated[Settings, Depends(get_app_settings)],
    x_trace_id: Annotated[str | None, Header(alias="X-Trace-Id")] = None,
    x_correlation_id: Annotated[
        str | None, Header(alias="X-Correlation-Id")
    ] = None,
) -> ActivityAcceptedResponse:
    """Persist a raw activity and outbox event atomically in one transaction."""
    trace_id = (x_trace_id or "").strip() or str(uuid.uuid4())
    correlation_id = (x_correlation_id or "").strip() or str(uuid.uuid4())
    activity_id = uuid.uuid4()
    event_id = uuid.uuid4()

    event = ActivityCompletedEvent.from_request(payload, event_id=event_id)
    event_payload = event.model_dump(mode="json")
    now_iso = datetime.now(UTC).isoformat()

    raw_activity = RawActivity(
        id=activity_id,
        event_id=event_id,
        user_id=event.user_id,
        squad_id=event.squad_id,
        activity_type=event.activity_type.value,
        distance_meters=event.distance_meters,
        duration_seconds=event.duration_seconds,
        xp_earned=event.xp_earned,
        occurred_at=event.occurred_at,
        trace_id=trace_id,
        correlation_id=correlation_id,
    )
    outbox_event = OutboxEvent(
        aggregate_type="activity",
        aggregate_id=activity_id,
        event_type="activity.completed",
        topic=settings.kafka_topic,
        partition_key=str(event.squad_id),
        payload=event_payload,
        headers={
            "trace_id": trace_id,
            "correlation_id": correlation_id,
            "event_id": str(event_id),
            "event_type": "activity.completed",
            "schema_version": event.schema_version,
            "occurred_at": event.occurred_at.isoformat(),
            "timestamp": now_iso,
        },
        status=OutboxStatus.PENDING.value,
    )

    db.add(raw_activity)
    db.add(outbox_event)
    # Commit before returning: FastAPI may run yield-dependency teardown after the
    # response is sent, which would acknowledge activities that failed to persist.
    db.commit()

    response.headers["X-Trace-Id"] = trace_id
    response.headers["X-Correlation-Id"] = correlation_id

    return ActivityAcceptedResponse(
        activity_id=activity_id,
        event_id=event_id,
        trace_id=trace_id,
        correlation_id=correlation_id,
        occurred_at=event.occurred_at,
    )
