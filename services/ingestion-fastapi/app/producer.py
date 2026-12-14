"""Kafka producer wrapper for publishing serialized domain events."""

import contextlib
import json
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from typing import Any, Protocol

from confluent_kafka import KafkaError, KafkaException, Message, Producer

from app.config import Settings, get_settings


class KafkaPublishError(RuntimeError):
    """Raised when Kafka fails to acknowledge delivery of an event."""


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

    REQUIRED_HEADERS = ("trace_id", "correlation_id", "event_id", "timestamp")

    def __init__(
        self,
        settings: Settings | None = None,
        producer: ProducerProtocol | None = None,
        flush_timeout_seconds: float = 5.0,
    ) -> None:
        self._settings = settings or get_settings()
        self._flush_timeout_seconds = flush_timeout_seconds
        self._producer: ProducerProtocol = producer or Producer(
            {
                "bootstrap.servers": self._settings.kafka_bootstrap_servers,
                "acks": "all",
                "enable.idempotence": True,
            }
        )

    def publish(
        self,
        topic: str,
        key: str,
        payload: Mapping[str, Any],
        headers: Mapping[str, str] | None = None,
    ) -> None:
        """Serialize payload as JSON, attach UTF-8 key and headers, and flush."""
        if not key:
            raise ValueError("Kafka partition key (squad_id) must be non-empty.")

        serialized_payload = json.dumps(
            dict(payload),
            separators=(",", ":"),
            sort_keys=True,
        ).encode("utf-8")
        encoded_key = key.encode("utf-8")
        kafka_headers = self._build_headers(payload=payload, headers=headers)

        delivery_error: KafkaError | None = None
        delivered = False

        def _on_delivery(err: KafkaError | None, _msg: Message) -> None:
            nonlocal delivery_error, delivered
            delivered = True
            delivery_error = err

        try:
            self._producer.produce(
                topic=topic,
                value=serialized_payload,
                key=encoded_key,
                headers=kafka_headers,
                on_delivery=_on_delivery,
            )
            remaining = self._producer.flush(self._flush_timeout_seconds)
        except (KafkaException, BufferError, OSError) as exc:
            raise KafkaPublishError(
                f"Failed to publish event to topic '{topic}': {exc}"
            ) from exc

        if delivery_error is not None:
            raise KafkaPublishError(
                f"Kafka delivery failed for topic '{topic}': {delivery_error}"
            )
        if remaining > 0 or not delivered:
            raise KafkaPublishError(
                f"Kafka delivery timed out for topic '{topic}' "
                f"(remaining={remaining})."
            )

    def _build_headers(
        self,
        *,
        payload: Mapping[str, Any],
        headers: Mapping[str, str] | None,
    ) -> list[tuple[str, str | bytes | None]]:
        merged: dict[str, str] = {
            str(k): str(v) for k, v in (headers or {}).items()
        }
        if "event_id" not in merged and "event_id" in payload:
            merged["event_id"] = str(payload["event_id"])
        if "timestamp" not in merged:
            merged["timestamp"] = datetime.now(UTC).isoformat()

        missing = [name for name in self.REQUIRED_HEADERS if not merged.get(name)]
        if missing:
            raise ValueError(
                f"Missing required Kafka headers: {', '.join(missing)}"
            )

        return [(k, v.encode("utf-8")) for k, v in merged.items()]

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
