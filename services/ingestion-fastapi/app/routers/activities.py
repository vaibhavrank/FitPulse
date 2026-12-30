"""Ingestion endpoints for completed physical activities."""

import uuid
from datetime import timedelta
from typing import Annotated, Any, Literal, NamedTuple

from fastapi import APIRouter, Header, HTTPException, Query, Response, status
from pydantic import ValidationError
from sqlalchemy import select

from app.activity_store import ActivityConflictError, store_activity
from app.dependencies import AppSettings, CurrentUserId, DbSession
from app.geo import route_distance
from app.models import ActivityParts, ActivityRoute, RawActivity, SquadMember, as_utc
from app.parts import main_type, measure_parts, own_way
from app.schemas import (
    MAX_AVERAGE_SPEED,
    ActivityAcceptedResponse,
    ActivityCompletedEvent,
    ActivityCompleteRequest,
    ActivityRecord,
    ActivityRouteResponse,
    ActivitySyncRequest,
    ActivitySyncResponse,
    ActivitySyncResult,
    ActivityType,
    MeasuredPart,
    SyncedActivity,
    TerritoryClaimedEvent,
)
from app.territories import cell_boundary, claimed_cells
from app.xp import calculate_parts_xp, calculate_xp, floors_from_xp

router = APIRouter(prefix="/api/v1/activities", tags=["activities"])


def _to_event(
    request: ActivityCompleteRequest, user_id: uuid.UUID
) -> ActivityCompletedEvent:
    """Combine a request with the server's own user ID and XP."""
    return ActivityCompletedEvent.from_request(
        request,
        user_id=user_id,
        xp_earned=calculate_xp(
            request.activity_type,
            request.distance_meters,
            request.duration_seconds,
            request.floors_climbed,
        ),
        event_id=request.event_id,
    )


@router.get("")
def list_activities(
    user_id: CurrentUserId,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 100,
) -> list[ActivityRecord]:
    """Return the user's own latest activities, newest first.

    A phone that lost its copy, or a new one, restores its history from this.
    """
    rows = db.scalars(
        select(RawActivity)
        .where(RawActivity.user_id == user_id)
        .order_by(RawActivity.occurred_at.desc())
        .limit(limit)
    ).all()
    parts = {
        row.activity_id: row.parts
        for row in db.execute(
            select(ActivityParts.activity_id, ActivityParts.parts).where(
                ActivityParts.activity_id.in_([row.id for row in rows])
            )
        )
    }
    return [
        ActivityRecord(
            event_id=row.event_id,
            squad_id=row.squad_id,
            activity_type=ActivityType(row.activity_type),
            distance_meters=row.distance_meters,
            duration_seconds=row.duration_seconds,
            xp_earned=row.xp_earned,
            occurred_at=as_utc(row.occurred_at),
            floors_climbed=floors_from_xp(
                ActivityType(row.activity_type), row.xp_earned
            ),
            parts=[MeasuredPart.model_validate(part) for part in parts[row.id]]
            if row.id in parts
            else None,
        )
        for row in rows
    ]


@router.get("/{event_id}/route")
def read_route(
    event_id: uuid.UUID, user_id: CurrentUserId, db: DbSession
) -> ActivityRouteResponse:
    """Return the GPS route, stairs and lifts of one of the user's own activities."""
    found = db.execute(
        select(ActivityRoute, ActivityParts)
        .select_from(RawActivity)
        .outerjoin(ActivityRoute, ActivityRoute.activity_id == RawActivity.id)
        .outerjoin(ActivityParts, ActivityParts.activity_id == RawActivity.id)
        .where(RawActivity.event_id == event_id, RawActivity.user_id == user_id)
    ).one_or_none()
    route, parts = found or (None, None)
    if route is None and not (parts and parts.climbs):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No route was recorded for this workout.",
        )
    return ActivityRouteResponse.model_validate(
        {
            "points": route.points if route else [],
            "pauses": route.pauses if route else [],
            "climbs": parts.climbs if parts else [],
        }
    )


@router.post(
    "/complete",
    response_model=ActivityAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def complete_activity(
    payload: ActivityCompleteRequest,
    response: Response,
    user_id: CurrentUserId,
    db: DbSession,
    settings: AppSettings,
    x_trace_id: Annotated[str | None, Header(alias="X-Trace-Id")] = None,
    x_correlation_id: Annotated[str | None, Header(alias="X-Correlation-Id")] = None,
) -> ActivityAcceptedResponse:
    """Persist a raw activity and outbox event atomically in one transaction.

    The user comes from the access token and XP from the server's own rules.
    Retries carrying the same client-supplied event_id return the original result
    without storing or publishing the activity again.
    """
    if db.get(SquadMember, (user_id, payload.squad_id)) is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this squad.",
        )

    trace_id = (x_trace_id or "").strip() or str(uuid.uuid4())
    correlation_id = (x_correlation_id or "").strip() or str(uuid.uuid4())
    try:
        activity = store_activity(
            db,
            _to_event(payload, user_id),
            topic=settings.kafka_topic,
            trace_id=trace_id,
            correlation_id=correlation_id,
        )
    except ActivityConflictError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="event_id was already used for a different activity.",
        ) from None

    # A retry reports the identifiers of the original submission.
    response.headers["X-Trace-Id"] = activity.trace_id
    response.headers["X-Correlation-Id"] = activity.correlation_id

    return ActivityAcceptedResponse(
        activity_id=activity.id,
        event_id=activity.event_id,
        trace_id=activity.trace_id,
        correlation_id=activity.correlation_id,
        occurred_at=payload.occurred_at,
    )


@router.post("/sync", response_model=ActivitySyncResponse)
def sync_activities(
    payload: ActivitySyncRequest,
    user_id: CurrentUserId,
    db: DbSession,
    settings: AppSettings,
    x_correlation_id: Annotated[
        str | None, Header(alias="X-Correlation-Id", max_length=128)
    ] = None,
) -> ActivitySyncResponse:
    """Store workouts that were finished offline.

    Each workout succeeds or fails on its own, so one bad workout never blocks the
    rest. Sending a batch again is safe: every event_id counts once.
    """
    correlation_id = (x_correlation_id or "").strip() or str(uuid.uuid4())
    squad_ids = set(
        db.scalars(select(SquadMember.squad_id).where(SquadMember.user_id == user_id))
    )
    results: list[ActivitySyncResult | None] = [None] * len(payload.activities)
    ready: list[_Ready] = []

    for index, item in enumerate(payload.activities):
        try:
            workout = SyncedActivity.model_validate(item)
            event, parts = _measure(workout, user_id)
        except ValidationError as exc:
            results[index] = _rejected(_read_event_id(item), "invalid", _describe(exc))
            continue
        if workout.squad_id not in squad_ids:
            results[index] = _rejected(
                workout.event_id, "not_a_member", "You are not a member of this squad."
            )
            continue
        ready.append(_Ready(index, event, workout, parts))

    # Oldest first, because streaks count days in the order they are scored.
    for index, event, workout, parts in sorted(
        ready, key=lambda entry: entry.event.occurred_at
    ):
        try:
            activity = store_activity(
                db,
                event,
                topic=settings.kafka_topic,
                trace_id=str(uuid.uuid4()),
                correlation_id=correlation_id,
                route=workout.route,
                pauses=workout.pauses,
                parts=parts,
                climbs=workout.climbs,
                claims=_claims(event, workout) if workout.route else [],
                territories_topic=settings.kafka_territories_topic,
            )
        except ActivityConflictError:
            results[index] = _rejected(
                event.event_id,
                "event_id_conflict",
                "event_id was already used for a different activity.",
            )
            continue
        results[index] = ActivitySyncResult(
            event_id=activity.event_id,
            status="accepted",
            distance_meters=activity.distance_meters,
            xp_earned=activity.xp_earned,
        )
    return ActivitySyncResponse(results=[result for result in results if result])


class _Ready(NamedTuple):
    """Workout that can be stored, with its place in the batch."""

    position: int
    event: ActivityCompletedEvent
    workout: SyncedActivity
    parts: list[MeasuredPart] | None


def _claims(
    event: ActivityCompletedEvent, workout: SyncedActivity
) -> list[TerritoryClaimedEvent]:
    """Announce each map area that the route enclosed, dated when its loop closed."""
    started_at = event.occurred_at - timedelta(seconds=event.duration_seconds)
    route, pauses = workout.route or [], workout.pauses
    max_speed = MAX_AVERAGE_SPEED[event.activity_type]
    if workout.parts is not None:
        route, pauses = own_way(route, workout.parts, pauses)
        max_speed = MAX_AVERAGE_SPEED[ActivityType.CYCLING]
    if not route:
        return []
    cells = claimed_cells(route, max_speed, pauses)
    return [
        TerritoryClaimedEvent(
            # Points may run past the reported duration; claims must not.
            occurred_at=min(started_at + timedelta(seconds=seconds), event.occurred_at),
            user_id=event.user_id,
            squad_id=event.squad_id,
            territory_id=f"H3_{cell}",
            polygon_coordinates=cell_boundary(cell),
        )
        for cell, seconds in cells.items()
    ]


def _measure(
    workout: SyncedActivity, user_id: uuid.UUID
) -> tuple[ActivityCompletedEvent, list[MeasuredPart] | None]:
    """Work out distance and XP, with the same limits as a single submission."""
    shared = workout.model_dump(
        include={"event_id", "squad_id", "duration_seconds", "occurred_at"}
    )
    if workout.parts is not None:
        parts, distance = measure_parts(
            workout.parts, workout.route or [], workout.pauses
        )
        # Checks the time and the duration. The speed was limited in each part.
        request = ActivityCompleteRequest.model_validate(
            {**shared, "activity_type": main_type(parts), "distance_meters": 0}
        )
        event = _to_event(request, user_id)
        return event.model_copy(
            update={
                "distance_meters": distance,
                "xp_earned": calculate_parts_xp(parts),
            }
        ), parts

    assert workout.activity_type is not None
    distance_sent = workout.distance_meters
    if workout.route is not None:
        distance_sent = route_distance(
            workout.route, MAX_AVERAGE_SPEED[workout.activity_type], workout.pauses
        )
    request = ActivityCompleteRequest.model_validate(
        {
            **shared,
            "activity_type": workout.activity_type,
            "floors_climbed": workout.floors_climbed,
            "distance_meters": distance_sent,
        }
    )
    return _to_event(request, user_id), None


def _read_event_id(item: Any) -> uuid.UUID | None:
    """Return the event_id of a workout that failed validation, if it has one."""
    try:
        return uuid.UUID(item["event_id"])
    except (TypeError, KeyError, ValueError, AttributeError):
        return None


def _describe(error: ValidationError) -> str:
    """Summarise the first problem in one line."""
    first = error.errors(include_url=False, include_input=False)[0]
    location = ".".join(str(part) for part in first["loc"])
    return f"{location}: {first['msg']}" if location else str(first["msg"])


def _rejected(
    event_id: uuid.UUID | None,
    reason: Literal["invalid", "not_a_member", "event_id_conflict"],
    detail: str,
) -> ActivitySyncResult:
    return ActivitySyncResult(
        event_id=event_id, status="rejected", reason=reason, detail=detail
    )
