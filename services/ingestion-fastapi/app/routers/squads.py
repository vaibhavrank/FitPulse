"""Squad creation and membership endpoints."""

import secrets
import uuid

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.dependencies import AppSettings, CurrentUserId, DbSession
from app.member_updates import announce_new_squad
from app.models import Squad, SquadMember, User
from app.schemas import (
    SquadCreateRequest,
    SquadJoinRequest,
    SquadMemberResponse,
    SquadResponse,
)

router = APIRouter(prefix="/api/v1/squads", tags=["squads"])

# No 0/O or 1/I, which are easy to misread. Ten characters give 50 random bits.
_INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_INVITE_LENGTH = 10


def _to_response(squad: Squad) -> SquadResponse:
    return SquadResponse(id=squad.id, name=squad.name, invite_code=squad.invite_code)


@router.post("", response_model=SquadResponse, status_code=status.HTTP_201_CREATED)
def create_squad(
    payload: SquadCreateRequest,
    user_id: CurrentUserId,
    db: DbSession,
    settings: AppSettings,
) -> SquadResponse:
    """Create a squad with the signed-in user as its first member."""
    squad = Squad(
        id=uuid.uuid4(),
        name=payload.name,
        invite_code="".join(
            secrets.choice(_INVITE_ALPHABET) for _ in range(_INVITE_LENGTH)
        ),
    )
    db.add(squad)
    db.flush()
    db.add(SquadMember(user_id=user_id, squad_id=squad.id))
    announce_new_squad(db, user_id, settings)
    db.commit()
    return _to_response(squad)


@router.get("", response_model=list[SquadResponse])
def list_my_squads(user_id: CurrentUserId, db: DbSession) -> list[SquadResponse]:
    """List the signed-in user's squads, in the order they joined."""
    squads = db.scalars(
        select(Squad)
        .join(SquadMember, SquadMember.squad_id == Squad.id)
        .where(SquadMember.user_id == user_id)
        .order_by(SquadMember.joined_at)
    )
    return [_to_response(squad) for squad in squads]


@router.post("/join", response_model=SquadResponse)
def join_squad(
    payload: SquadJoinRequest,
    user_id: CurrentUserId,
    db: DbSession,
    settings: AppSettings,
) -> SquadResponse:
    """Join a squad by invite code; joining again changes nothing."""
    squad = db.scalar(
        select(Squad).where(Squad.invite_code == payload.invite_code.upper())
    )
    if squad is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No squad has this invite code.",
        )
    response = _to_response(squad)
    if db.get(SquadMember, (user_id, squad.id)) is None:
        db.add(SquadMember(user_id=user_id, squad_id=squad.id))
        try:
            db.flush()
            announce_new_squad(db, user_id, settings)
            db.commit()
        except IntegrityError:
            # A simultaneous request from the same user joined first.
            db.rollback()
            if db.get(SquadMember, (user_id, response.id)) is None:
                raise
    return response


@router.get("/{squad_id}/members", response_model=list[SquadMemberResponse])
def list_members(
    squad_id: uuid.UUID, user_id: CurrentUserId, db: DbSession
) -> list[SquadMemberResponse]:
    """List a squad's members, in the order they joined, to its members only."""
    members = [
        SquadMemberResponse(user_id=user.id, display_name=user.display_name)
        for user in db.scalars(
            select(User)
            .join(SquadMember, SquadMember.user_id == User.id)
            .where(SquadMember.squad_id == squad_id)
            .order_by(SquadMember.joined_at)
        )
    ]
    if user_id not in {member.user_id for member in members}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this squad.",
        )
    return members
