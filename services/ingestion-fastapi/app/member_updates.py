"""Announces a member's squads and phones to the scoring service, which sends alerts."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import DeviceToken, Squad, SquadMember, User
from app.outbox import outbox_event
from app.schemas import MemberSquad, MemberUpdatedEvent

MAX_DEVICES = 10


def announce_member(db: Session, user_id: uuid.UUID, settings: Settings) -> None:
    """Add the member's current squads and phones to the outbox; the caller commits."""
    db.flush()
    # One change at a time, so that the last event always holds the latest state.
    db.execute(select(User.id).where(User.id == user_id).with_for_update())
    squads = db.scalars(
        select(Squad)
        .join(SquadMember, SquadMember.squad_id == Squad.id)
        .where(SquadMember.user_id == user_id)
        .order_by(SquadMember.joined_at)
    )
    tokens = db.scalars(
        select(DeviceToken.token)
        .where(DeviceToken.user_id == user_id)
        .order_by(DeviceToken.registered_at.desc())
        .limit(MAX_DEVICES)
    )
    event = MemberUpdatedEvent(
        occurred_at=datetime.now(UTC),
        user_id=user_id,
        squads=[MemberSquad(squad_id=squad.id, name=squad.name) for squad in squads],
        device_tokens=list(tokens),
    )
    db.add(
        outbox_event(
            event,
            aggregate_id=user_id,
            aggregate_type="member",
            event_type="member.updated",
            topic=settings.kafka_members_topic,
            trace_id=str(uuid.uuid4()),
            correlation_id=str(uuid.uuid4()),
        )
    )


def announce_new_squad(db: Session, user_id: uuid.UUID, settings: Settings) -> None:
    """Announce a change of squads, if the member has a phone to send alerts to."""
    has_device = select(DeviceToken.token).where(DeviceToken.user_id == user_id)
    if db.scalar(has_device.limit(1)) is not None:
        announce_member(db, user_id, settings)
