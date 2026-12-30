"""SQLAlchemy ORM models for the ingestion bounded context."""

import uuid
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    """Base declarative class for ingestion ORM models."""


class OutboxStatus(StrEnum):
    """Lifecycle states for transactional outbox rows."""

    PENDING = "PENDING"
    PUBLISHED = "PUBLISHED"
    FAILED = "FAILED"


def _utc_now() -> datetime:
    return datetime.now(UTC)


def as_utc(value: datetime) -> datetime:
    """Read a stored timestamp as UTC; SQLite drops the time zone."""
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


class User(Base):
    """Account that can sign in and submit activities."""

    __tablename__ = "users"
    __table_args__ = {"schema": "ingestion"}

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    email: Mapped[str] = mapped_column(String(254), nullable=False, unique=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    display_name: Mapped[str] = mapped_column(String(50), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utc_now
    )


class AuthSession(Base):
    """Signed-in device, identified by its current refresh token's hash."""

    __tablename__ = "auth_sessions"
    __table_args__ = (
        Index("idx_auth_sessions_user", "user_id"),
        {"schema": "ingestion"},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ingestion.users.id", ondelete="CASCADE"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    previous_token_hash: Mapped[str | None] = mapped_column(String(64))
    rotated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utc_now
    )


class Squad(Base):
    """Group of users who earn XP together."""

    __tablename__ = "squads"
    __table_args__ = {"schema": "ingestion"}

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    name: Mapped[str] = mapped_column(String(50), nullable=False)
    invite_code: Mapped[str] = mapped_column(String(16), nullable=False, unique=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utc_now
    )


class SquadMember(Base):
    """Membership that lets a user submit activities for a squad."""

    __tablename__ = "squad_members"
    __table_args__ = {"schema": "ingestion"}

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ingestion.users.id", ondelete="CASCADE"), primary_key=True
    )
    squad_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ingestion.squads.id", ondelete="CASCADE"), primary_key=True
    )
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utc_now
    )


class DeviceToken(Base):
    """Phone that receives push notifications for the user signed in on it."""

    __tablename__ = "device_tokens"
    __table_args__ = (
        Index("idx_device_tokens_user", "user_id"),
        {"schema": "ingestion"},
    )

    token: Mapped[str] = mapped_column(String(1000), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ingestion.users.id", ondelete="CASCADE"), nullable=False
    )
    registered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )


class BuildingFloors(Base):
    """Number of floors that a user gave for a building; it does not say who."""

    __tablename__ = "building_floors"
    __table_args__ = (
        CheckConstraint("floors BETWEEN 1 AND 200", name="ck_building_floors"),
        {"schema": "ingestion"},
    )

    # Middle of the outline, in steps of 0.00001 degrees.
    latitude: Mapped[int] = mapped_column(Integer, primary_key=True)
    longitude: Mapped[int] = mapped_column(Integer, primary_key=True)
    floors: Mapped[int] = mapped_column(Integer, nullable=False)


class RawActivity(Base):
    """Persisted raw activity submission owned by the ingestion service."""

    __tablename__ = "raw_activities"
    __table_args__ = (
        CheckConstraint("distance_meters >= 0", name="ck_raw_activities_distance"),
        CheckConstraint("duration_seconds >= 1", name="ck_raw_activities_duration"),
        CheckConstraint("xp_earned >= 0", name="ck_raw_activities_xp"),
        Index(
            "idx_raw_activities_squad_occurred",
            "squad_id",
            text("occurred_at DESC"),
        ),
        Index(
            "idx_raw_activities_user_occurred",
            "user_id",
            text("occurred_at DESC"),
        ),
        {"schema": "ingestion"},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    event_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        nullable=False,
        unique=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    squad_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    activity_type: Mapped[str] = mapped_column(String(32), nullable=False)
    distance_meters: Mapped[float] = mapped_column(Float, nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    xp_earned: Mapped[int] = mapped_column(Integer, nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    trace_id: Mapped[str] = mapped_column(String(128), nullable=False)
    correlation_id: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utc_now,
        server_default=func.now(),
    )


class ActivityRoute(Base):
    """GPS route of an activity: [longitude, latitude, seconds since the start]."""

    __tablename__ = "activity_routes"
    __table_args__ = {"schema": "ingestion"}

    activity_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ingestion.raw_activities.id", ondelete="CASCADE"),
        primary_key=True,
    )
    points: Mapped[list[list[float]]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"), nullable=False
    )
    # Seconds since the start at which the user paused.
    pauses: Mapped[list[float]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"), nullable=False, default=list
    )


class ActivityParts(Base):
    """Activities within one workout, and the heights of its stairs and lifts."""

    __tablename__ = "activity_parts"
    __table_args__ = {"schema": "ingestion"}

    activity_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ingestion.raw_activities.id", ondelete="CASCADE"),
        primary_key=True,
    )
    parts: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"), nullable=False
    )
    climbs: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"), nullable=False
    )


class OutboxEvent(Base):
    """Transactional outbox row awaiting or confirming Kafka publication."""

    __tablename__ = "outbox_events"
    __table_args__ = (
        Index(
            "idx_outbox_pending",
            "status",
            "created_at",
            postgresql_where=text("status = 'PENDING'"),
        ),
        {"schema": "ingestion"},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    aggregate_type: Mapped[str] = mapped_column(String(100), nullable=False)
    aggregate_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    topic: Mapped[str] = mapped_column(String(150), nullable=False)
    partition_key: Mapped[str] = mapped_column(String(100), nullable=False)
    payload: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=False,
    )
    headers: Mapped[dict[str, str]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=False,
        default=dict,
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=OutboxStatus.PENDING.value,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utc_now,
        server_default=func.now(),
    )
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
