"""Shared pytest fixtures for ingestion service unit and API tests."""

import os
import uuid
from collections.abc import Callable, Iterator
from typing import Any

import pytest
from confluent_kafka import KafkaError, Message
from fastapi.testclient import TestClient
from sqlalchemy import StaticPool, create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.models import Base

# Importing app.main builds the app, which refuses to start without a signing key.
os.environ.setdefault("JWT_SECRET", "test-only-signing-key-0123456789abcdef")


def sign_up(client: TestClient) -> dict[str, str]:
    """Register a new user and return their Authorization header."""
    response = client.post(
        "/api/v1/auth/register",
        json={
            "email": f"{uuid.uuid4()}@example.com",
            "password": "correct horse",
            "display_name": "Asha",
        },
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def create_squad(client: TestClient, auth: dict[str, str]) -> dict[str, str]:
    """Create a squad owned by the given user."""
    response = client.post("/api/v1/squads", json={"name": "Dawn Run"}, headers=auth)
    assert response.status_code == 201, response.text
    squad: dict[str, str] = response.json()
    return squad


class InMemoryKafkaProducer:
    """Test double implementing ProducerProtocol without a live Kafka broker."""

    def __init__(self, *, fail_with: KafkaError | Exception | None = None) -> None:
        self.fail_with = fail_with
        self.produced: list[dict[str, Any]] = []
        self.flush_calls: list[float] = []
        self.remaining_on_flush = 0
        self.skip_callback = False

    def produce(
        self,
        topic: str,
        value: str | bytes | None = None,
        key: str | bytes | None = None,
        *,
        headers: list[tuple[str, str | bytes | None]] | None = None,
        on_delivery: Callable[[KafkaError | None, Message], None] | None = None,
    ) -> None:
        if isinstance(self.fail_with, Exception):
            raise self.fail_with

        self.produced.append(
            {
                "topic": topic,
                "value": value,
                "key": key,
                "headers": headers or [],
            }
        )
        if on_delivery is not None and not self.skip_callback:
            err = self.fail_with if isinstance(self.fail_with, KafkaError) else None
            on_delivery(err, None)  # type: ignore[arg-type]

    def flush(self, timeout: float = -1) -> int:
        self.flush_calls.append(timeout)
        return self.remaining_on_flush

    def list_topics(
        self, topic: str | None = None, timeout: float = -1
    ) -> dict[str, Any]:
        if isinstance(self.fail_with, Exception):
            raise self.fail_with
        return {"topics": {}}


@pytest.fixture
def sqlite_session_factory() -> Iterator[sessionmaker[Session]]:
    """Provide an isolated in-memory SQLite session factory mapped to ingestion."""
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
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


@pytest.fixture
def fake_kafka_producer() -> InMemoryKafkaProducer:
    """Return a fresh in-memory Kafka producer test double."""
    return InMemoryKafkaProducer()
