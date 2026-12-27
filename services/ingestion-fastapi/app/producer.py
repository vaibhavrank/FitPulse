"""Kafka producer wrapper for publishing serialized domain events."""

import contextlib
import json
import logging
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import partial
from typing import Any, Protocol

from confluent_kafka import KafkaError, KafkaException, Message, Producer

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

# Kafka gives up on an unconfirmed event after this long. The flush waits longer, so
# every event has a final outcome before the outbox worker retries any of them.
DELIVERY_TIMEOUT_SECONDS = 5.0


class KafkaPublishError(RuntimeError):
    """Kafka did not confirm an event; sending it again may work."""


@dataclass(frozen=True)
class OutboundEvent:
    """Event to publish, keyed by squad_id."""

    topic: str
    key: str
    payload: Mapping[str, Any]
    headers: Mapping[str, str]


class EventPublisher(Protocol):
    """Carries events to the scoring service."""

    def publish_batch(
        self, events: Sequence[OutboundEvent]
    ) -> list[Exception | None]: ...

    def check_connectivity(self) -> bool: ...

    def close(self) -> None: ...


REQUIRED_HEADERS = ("trace_id", "correlation_id", "event_id", "timestamp")


def event_json(event: OutboundEvent) -> str:
    """Serialize the payload of an event."""
    if not event.key:
        raise ValueError("Event key (squad_id) must be non-empty.")
    return json.dumps(dict(event.payload), separators=(",", ":"), sort_keys=True)


def event_headers(event: OutboundEvent) -> dict[str, str]:
    """Complete the headers of an event and check that none is missing."""
    merged = {str(k): str(v) for k, v in (event.headers or {}).items()}
    if "event_id" not in merged and "event_id" in event.payload:
        merged["event_id"] = str(event.payload["event_id"])
    if "timestamp" not in merged:
        merged["timestamp"] = datetime.now(UTC).isoformat()

    missing = [name for name in REQUIRED_HEADERS if not merged.get(name)]
    if missing:
        raise ValueError(f"Missing required event headers: {', '.join(missing)}")
    return merged


class ProducerProtocol(Protocol):
    """Minimal confluent-kafka Producer interface for dependency injection."""

    def produce(
        self,
        topic: str,
        value: str | bytes | None = None,
        key: str | bytes | None = None,
        *,
        headers: list[tuple[str, str | bytes | None]] | None = None,
        on_delivery: Callable[[KafkaError | None, Message], None] | None = None,
    ) -> None: ...

    def flush(self, timeout: float = -1) -> int: ...

    def list_topics(
        self, topic: str | None = None, timeout: float = -1
    ) -> Any: ...


class KafkaProducerWrapper:
    """Thread-safe JSON producer wrapper with squad_id keying and trace headers."""

    def __init__(
        self,
        settings: Settings | None = None,
        producer: ProducerProtocol | None = None,
        flush_timeout_seconds: float = 2 * DELIVERY_TIMEOUT_SECONDS,
    ) -> None:
        self._settings = settings or get_settings()
        self._flush_timeout_seconds = flush_timeout_seconds
        self._producer: ProducerProtocol = producer or Producer(
            {
                "bootstrap.servers": self._settings.kafka_bootstrap_servers,
                "acks": "all",
                "enable.idempotence": True,
                "delivery.timeout.ms": int(DELIVERY_TIMEOUT_SECONDS * 1000),
            }
        )

    def publish_batch(self, events: Sequence[OutboundEvent]) -> list[Exception | None]:
        """Send events in order, wait for all of them and return each one's outcome.

        None means that Kafka confirmed the event. KafkaPublishError means that it can
        be retried. Any other exception means that the event itself is invalid.
        """
        outcomes: list[Exception | None] = [
            KafkaPublishError("Kafka did not confirm delivery in time.")
            for _ in events
        ]

        def _on_delivery(index: int, err: KafkaError | None, _msg: Message) -> None:
            outcomes[index] = (
                None if err is None else KafkaPublishError(f"Delivery failed: {err}")
            )

        try:
            for index, event in enumerate(events):
                try:
                    record = self._serialize(event)
                except (ValueError, TypeError) as exc:
                    outcomes[index] = exc
                    continue
                self._producer.produce(
                    **record, on_delivery=partial(_on_delivery, index)
                )
        except (KafkaException, BufferError, OSError) as exc:
            # The remaining events stay unsent, so that none overtakes this one.
            logger.warning("Kafka rejected an event; the rest will wait: %s", exc)

        try:
            self._producer.flush(self._flush_timeout_seconds)
        except (KafkaException, OSError) as exc:
            logger.warning("Kafka flush failed: %s", exc)
        return outcomes

    def _serialize(self, event: OutboundEvent) -> dict[str, Any]:
        """Build a JSON record with a UTF-8 key and headers."""
        return {
            "topic": event.topic,
            "value": event_json(event).encode("utf-8"),
            "key": event.key.encode("utf-8"),
            "headers": [
                (name, value.encode("utf-8"))
                for name, value in event_headers(event).items()
            ],
        }

    def check_connectivity(self, timeout_seconds: float = 1.5) -> bool:
        """Verify Kafka broker reachability via cluster metadata query."""
        try:
            self._producer.list_topics(timeout=timeout_seconds)
            return True
        except Exception:
            return False

    def close(self, timeout_seconds: float | None = None) -> None:
        """Flush any buffered messages before shutdown."""
        timeout = (
            self._flush_timeout_seconds
            if timeout_seconds is None
            else timeout_seconds
        )
        with contextlib.suppress(Exception):
            # Best-effort flush on shutdown; outbox retains unpublished rows.
            self._producer.flush(timeout)
