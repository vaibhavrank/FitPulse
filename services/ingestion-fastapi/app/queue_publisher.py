"""Publishes events to a PostgreSQL table, for hosting without Kafka."""

import json
from collections.abc import Sequence

from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from app.producer import OutboundEvent, event_headers, event_json

_INSERT = text(
    "INSERT INTO queue.events (topic, event_key, payload, headers) "
    "VALUES (:topic, :key, :payload, CAST(:headers AS jsonb))"
)


class PostgresQueuePublisher:
    """Adds events to the queue that the scoring service reads in order."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def publish_batch(self, events: Sequence[OutboundEvent]) -> list[Exception | None]:
        """Add all valid events in one transaction and return each one's outcome.

        None means that the event is in the queue. An exception means that the event
        itself is invalid. A database error is raised, and no event is added.
        """
        outcomes: list[Exception | None] = []
        rows: list[dict[str, str]] = []
        for event in events:
            try:
                rows.append(
                    {
                        "topic": event.topic,
                        "key": event.key,
                        "payload": event_json(event),
                        "headers": json.dumps(event_headers(event)),
                    }
                )
            except (ValueError, TypeError) as exc:
                outcomes.append(exc)
            else:
                outcomes.append(None)
        if rows:
            with self._session_factory() as session, session.begin():
                session.execute(_INSERT, rows)
        return outcomes

    def check_connectivity(self) -> bool:
        """Verify that the queue can be read."""
        try:
            with self._session_factory() as session:
                session.execute(text("SELECT 1 FROM queue.events LIMIT 1"))
            return True
        except Exception:
            return False

    def close(self) -> None:
        """Nothing to flush: every batch is committed when it is published."""
