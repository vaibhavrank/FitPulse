"""FastAPI application entrypoint and lifespan management."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings, get_settings
from app.db import get_session_factory
from app.outbox_worker import OutboxWorker
from app.producer import EventPublisher, KafkaProducerWrapper
from app.queue_publisher import PostgresQueuePublisher
from app.routers import activities, auth, buildings, challenges, devices, health, squads


def create_publisher(
    settings: Settings, session_factory: sessionmaker[Session]
) -> EventPublisher:
    """Connect to whatever carries events to the scoring service."""
    if settings.event_queue == "postgres":
        return PostgresQueuePublisher(session_factory)
    return KafkaProducerWrapper(settings=settings)


def create_app(
    *,
    settings: Settings | None = None,
    producer: EventPublisher | None = None,
    session_factory: sessionmaker[Session] | None = None,
) -> FastAPI:
    """Create and configure the FastAPI ingestion application."""
    resolved_settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        resolved_factory = session_factory or get_session_factory()
        resolved_producer = producer or create_publisher(
            resolved_settings, resolved_factory
        )
        outbox_worker = OutboxWorker(
            producer=resolved_producer,
            session_factory=resolved_factory,
            settings=resolved_settings,
        )
        application.state.settings = resolved_settings
        application.state.session_factory = resolved_factory
        application.state.producer = resolved_producer
        application.state.outbox_worker = outbox_worker

        await outbox_worker.start()
        try:
            yield
        finally:
            await outbox_worker.stop()
            resolved_producer.close()

    application = FastAPI(
        title="FitQuest Ingestion Service",
        version="0.1.0",
        description="FastAPI ingestion plane with PostgreSQL transactional outbox.",
        lifespan=lifespan,
    )
    application.include_router(health.router)
    application.include_router(auth.router)
    application.include_router(squads.router)
    application.include_router(activities.router)
    application.include_router(challenges.router)
    application.include_router(devices.router)
    application.include_router(buildings.router)
    return application


app = create_app()
