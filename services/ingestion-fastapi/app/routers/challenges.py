"""Endpoint for creating squad challenges."""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status
from sqlalchemy.exc import IntegrityError

from app.dependencies import AppSettings, CurrentUserId, DbSession
from app.models import OutboxEvent, SquadMember
from app.outbox import outbox_event
from app.schemas import (
    ChallengeAcceptedResponse,
    ChallengeCreatedEvent,
    ChallengeCreateRequest,
)

router = APIRouter(prefix="/api/v1/squads", tags=["challenges"])


@router.post(
    "/{squad_id}/challenges",
    response_model=ChallengeAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def create_challenge(
    squad_id: uuid.UUID,
    payload: ChallengeCreateRequest,
    user_id: CurrentUserId,
    db: DbSession,
    settings: AppSettings,
) -> ChallengeAcceptedResponse:
    """Announce a new squad goal; the scoring service keeps it and its progress."""
    if db.get(SquadMember, (user_id, squad_id)) is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this squad.",
        )
    event = ChallengeCreatedEvent(
        event_id=payload.challenge_id,
        occurred_at=datetime.now(UTC),
        user_id=user_id,
        squad_id=squad_id,
        title=payload.title,
        goal_type=payload.goal_type,
        target=payload.target,
        starts_at=payload.starts_at.astimezone(UTC),
        ends_at=payload.ends_at.astimezone(UTC),
    )
    row = outbox_event(
        event,
        aggregate_id=payload.challenge_id,
        aggregate_type="challenge",
        event_type="challenge.created",
        topic=settings.kafka_challenges_topic,
        trace_id=str(uuid.uuid4()),
        correlation_id=str(uuid.uuid4()),
    )
    # The primary key makes a retry of the same challenge conflict with the original.
    row.id = payload.challenge_id
    try:
        db.add(row)
        db.commit()
    except IntegrityError:
        db.rollback()
        original = db.get(OutboxEvent, payload.challenge_id)
        expected = event.model_dump(mode="json")
        if original is None or any(
            original.payload.get(field) != value
            for field, value in expected.items()
            if field != "occurred_at"
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="challenge_id was already used for a different challenge.",
            ) from None
    return ChallengeAcceptedResponse(challenge_id=payload.challenge_id)
