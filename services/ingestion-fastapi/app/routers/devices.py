"""Endpoints that choose which phones receive push notifications."""

from datetime import UTC, datetime

from fastapi import APIRouter, status

from app.dependencies import AppSettings, CurrentUserId, DbSession
from app.member_updates import announce_member
from app.models import DeviceToken
from app.schemas import DeviceRequest

router = APIRouter(prefix="/api/v1/devices", tags=["devices"])


@router.post("/register", status_code=status.HTTP_204_NO_CONTENT)
def register_device(
    payload: DeviceRequest, user_id: CurrentUserId, db: DbSession, settings: AppSettings
) -> None:
    """Send the signed-in user's alerts to this phone, and nobody else's."""
    db.merge(
        DeviceToken(
            token=payload.token, user_id=user_id, registered_at=datetime.now(UTC)
        )
    )
    announce_member(db, user_id, settings)
    db.commit()


@router.post("/unregister", status_code=status.HTTP_204_NO_CONTENT)
def unregister_device(
    payload: DeviceRequest, user_id: CurrentUserId, db: DbSession, settings: AppSettings
) -> None:
    """Stop sending alerts to this phone; the app calls this when signing out."""
    device = db.get(DeviceToken, payload.token)
    if device is not None and device.user_id == user_id:
        db.delete(device)
        announce_member(db, user_id, settings)
        db.commit()
