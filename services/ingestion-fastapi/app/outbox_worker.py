"""Background transactional outbox dispatcher worker."""

import asyncio
import contextlib
import logging
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings, get_settings
from app.db import get_session_factory
from app.models import OutboxEvent, OutboxStatus
from app.producer import KafkaProducerWrapper, KafkaPublishError

logger = logging.getLogger(__name__)


class OutboxWorker:
    """Polls PENDING outbox rows and publishes them to Kafka in order."""

    def __init__(
        self,
        producer: KafkaProducerWrapper,
        session_factory: sessionmaker[Session] | None = None,
        settings: Settings | None = None,
    ) -> None:
        resolved = settings or get_settings()
        self._producer = producer
        self._session_factory = session_factory or get_session_factory()
        self._poll_interval_seconds = resolved.outbox_poll_interval_seconds
        self._batch_size = resolved.outbox_batch_size
        self._stop_event: asyncio.Event | None = None
        self._task: asyncio.Task[None] | None = None

    @property
    def is_running(self) -> bool:
        """Return True when the background polling task is active."""
        return self._task is not None and not self._task.done()

    def process_pending_once(self) -> int:
        """Fetch and publish one batch of PENDING outbox events."""
        published_count = 0
        session = self._session_factory()
        try:
            stmt = (
                select(OutboxEvent)
                .where(OutboxEvent.status == OutboxStatus.PENDING.value)
                .order_by(OutboxEvent.created_at.asc())
                .limit(self._batch_size)
                .with_for_update(skip_locked=True)
            )
            pending_rows = list(session.scalars(stmt))
            for row in pending_rows:
                try:
                    self._producer.publish(
                        topic=row.topic,
                        key=row.partition_key,
                        payload=row.payload,
                        headers=row.headers,
                    )
                except KafkaPublishError as exc:
                    session.rollback()
                    logger.warning(
                        "Outbox publish failed for event_id=%s; will retry: %s",
                        row.aggregate_id,
                        exc,
                    )
                    break
                except (ValueError, TypeError) as exc:
                    logger.error(
                        "Non-retryable outbox payload error for id=%s: %s",
                        row.id,
                        exc,
                    )
                    row.status = OutboxStatus.FAILED.value
                    session.commit()
                    continue

                row.status = OutboxStatus.PUBLISHED.value
                row.published_at = datetime.now(UTC)
                session.commit()
                published_count += 1
        except Exception:
            session.rollback()
            raise
        finally:
            session.close()

        return published_count

    async def start(self) -> None:
        """Start the background asyncio polling task."""
        if self.is_running:
            return
        self._stop_event = asyncio.Event()
        self._task = asyncio.create_task(
            self._run_loop(),
            name="fitquest-outbox-worker",
        )
        logger.info("Outbox worker started.")

    async def stop(self) -> None:
        """Signal the worker to stop and wait for graceful completion."""
        if self._stop_event is not None:
            self._stop_event.set()
        if self._task is not None:
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            finally:
                self._task = None
                self._stop_event = None
        logger.info("Outbox worker stopped.")

    async def _run_loop(self) -> None:
        assert self._stop_event is not None
        while not self._stop_event.is_set():
            try:
                await asyncio.to_thread(self.process_pending_once)
            except Exception as exc:
                logger.exception("Unexpected error in outbox worker loop: %s", exc)

            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(
                    self._stop_event.wait(),
                    timeout=self._poll_interval_seconds,
                )
