"""Unit tests for ingestion ORM models and database session management."""

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import check_database_connectivity, session_scope
from app.models import Base, OutboxEvent, OutboxStatus, RawActivity


@pytest.fixture
def sqlite_session_factory() -> Iterator[sessionmaker[Session]]:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        execution_options={"schema_translate_map": {"ingestion": None}},
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    try:
        yield factory
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_raw_activity_and_outbox_commit_atomically(
    sqlite_session_factory: sessionmaker[Session],
) -> None:
    activity_id = uuid.uuid4()
    event_id = uuid.uuid4()
    user_id = uuid.uuid4()
    squad_id = uuid.uuid4()
    occurred_at = datetime(2026, 12, 12, 12, 0, tzinfo=UTC)

    with session_scope(sqlite_session_factory) as session:
        raw_activity = RawActivity(
            id=activity_id,
            event_id=event_id,
            user_id=user_id,
            squad_id=squad_id,
            activity_type="RUN",
            distance_meters=5000.0,
            duration_seconds=1500,
            xp_earned=500,
            occurred_at=occurred_at,
            trace_id="trace-123",
            correlation_id="corr-123",
        )
        outbox_event = OutboxEvent(
            aggregate_type="activity",
            aggregate_id=activity_id,
            event_type="activity.completed",
            topic="fitquest.activities",
            partition_key=str(squad_id),
            payload={
                "event_id": str(event_id),
                "schema_version": "1.0.0",
                "occurred_at": occurred_at.isoformat(),
                "user_id": str(user_id),
                "squad_id": str(squad_id),
                "activity_type": "RUN",
                "distance_meters": 5000.0,
                "duration_seconds": 1500,
                "xp_earned": 500,
            },
            headers={
                "trace_id": "trace-123",
                "correlation_id": "corr-123",
                "event_id": str(event_id),
            },
        )
        session.add(raw_activity)
        session.add(outbox_event)

    with session_scope(sqlite_session_factory) as verify_session:
        saved_activity = verify_session.scalar(
            select(RawActivity).where(RawActivity.event_id == event_id)
        )
        saved_outbox = verify_session.scalar(
            select(OutboxEvent).where(OutboxEvent.aggregate_id == activity_id)
        )
        assert saved_activity is not None
        assert saved_activity.activity_type == "RUN"
        assert saved_activity.created_at is not None

        assert saved_outbox is not None
        assert saved_outbox.status == OutboxStatus.PENDING
        assert saved_outbox.published_at is None
        assert saved_outbox.partition_key == str(squad_id)


def test_session_scope_rolls_back_on_error(
    sqlite_session_factory: sessionmaker[Session],
) -> None:
    event_id = uuid.uuid4()

    with (
        pytest.raises(RuntimeError, match="boom"),
        session_scope(sqlite_session_factory) as session,
    ):
        session.add(
            RawActivity(
                event_id=event_id,
                user_id=uuid.uuid4(),
                squad_id=uuid.uuid4(),
                activity_type="WALK",
                distance_meters=1200.0,
                duration_seconds=600,
                xp_earned=120,
                occurred_at=datetime(2026, 12, 12, 12, 0, tzinfo=UTC),
                trace_id="trace-err",
                correlation_id="corr-err",
            )
        )
        raise RuntimeError("boom")

    with session_scope(sqlite_session_factory) as verify_session:
        assert (
            verify_session.scalar(
                select(RawActivity).where(RawActivity.event_id == event_id)
            )
            is None
        )


def test_check_database_connectivity() -> None:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    try:
        assert check_database_connectivity(engine) is True
    finally:
        engine.dispose()
