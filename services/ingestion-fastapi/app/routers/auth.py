"""Account registration, sign-in and token refresh endpoints."""

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.dependencies import AppSettings, CurrentUserId, DbSession, unauthorized
from app.models import AuthSession, User, as_utc
from app.schemas import (
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)
from app.security import (
    InvalidTokenError,
    create_access_token,
    create_refresh_token,
    hash_password,
    hash_refresh_token,
    refresh_token_session_id,
    verify_password,
)

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

# A phone that loses the response to a refresh may repeat it with the old token.
REFRESH_RETRY_WINDOW = timedelta(seconds=60)


def _token_response(
    user_id: uuid.UUID, refresh_token: str, settings: Settings
) -> TokenResponse:
    return TokenResponse(
        access_token=create_access_token(user_id, settings),
        refresh_token=refresh_token,
        expires_in=settings.access_token_minutes * 60,
    )


def _start_session(db: Session, user_id: uuid.UUID, settings: Settings) -> str:
    """Add a signed-in session and return its refresh token."""
    session_id = uuid.uuid4()
    refresh_token = create_refresh_token(session_id)
    db.add(
        AuthSession(
            id=session_id,
            user_id=user_id,
            token_hash=hash_refresh_token(refresh_token),
            expires_at=datetime.now(UTC) + timedelta(days=settings.refresh_token_days),
        )
    )
    return refresh_token


@router.post(
    "/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED
)
def register(
    payload: RegisterRequest, db: DbSession, settings: AppSettings
) -> TokenResponse:
    """Create an account and sign it in."""
    user = User(
        id=uuid.uuid4(),
        email=payload.email,
        password_hash=hash_password(payload.password.get_secret_value()),
        display_name=payload.display_name,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        ) from None
    refresh_token = _start_session(db, user.id, settings)
    db.commit()
    return _token_response(user.id, refresh_token, settings)


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: DbSession, settings: AppSettings) -> TokenResponse:
    """Sign in with email and password."""
    user = db.scalar(select(User).where(User.email == payload.email))
    password_ok = verify_password(
        user.password_hash if user else None, payload.password.get_secret_value()
    )
    if user is None or not password_ok:
        raise unauthorized("Email or password is incorrect.")

    db.execute(
        delete(AuthSession).where(
            AuthSession.user_id == user.id,
            AuthSession.expires_at <= datetime.now(UTC),
        )
    )
    refresh_token = _start_session(db, user.id, settings)
    db.commit()
    return _token_response(user.id, refresh_token, settings)


@router.post("/refresh", response_model=TokenResponse)
def refresh(
    payload: RefreshRequest, db: DbSession, settings: AppSettings
) -> TokenResponse:
    """Exchange a refresh token for new tokens; each one works once.

    An older token means that it was copied, so its session is ended.
    """
    invalid = unauthorized("Refresh token is invalid or expired. Sign in again.")
    try:
        session_id = refresh_token_session_id(payload.refresh_token)
    except InvalidTokenError:
        raise invalid from None

    # The lock makes simultaneous refreshes of one session take turns.
    session = db.get(AuthSession, session_id, with_for_update=True)
    now = datetime.now(UTC)
    if session is None or as_utc(session.expires_at) <= now:
        raise invalid

    token_hash = hash_refresh_token(payload.refresh_token)
    if token_hash == session.token_hash:
        session.previous_token_hash = token_hash
        session.rotated_at = now
    elif not (
        token_hash == session.previous_token_hash
        and session.rotated_at is not None
        and now - as_utc(session.rotated_at) <= REFRESH_RETRY_WINDOW
    ):
        db.delete(session)
        db.commit()
        raise invalid

    refresh_token = create_refresh_token(session.id)
    session.token_hash = hash_refresh_token(refresh_token)
    session.expires_at = now + timedelta(days=settings.refresh_token_days)
    user_id = session.user_id
    db.commit()
    return _token_response(user_id, refresh_token, settings)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(payload: RefreshRequest, db: DbSession) -> None:
    """End the session; its access token still works until it expires."""
    try:
        session_id = refresh_token_session_id(payload.refresh_token)
    except InvalidTokenError:
        return
    db.execute(
        delete(AuthSession).where(
            AuthSession.id == session_id,
            AuthSession.token_hash == hash_refresh_token(payload.refresh_token),
        )
    )
    db.commit()


@router.get("/me", response_model=UserResponse)
def me(user_id: CurrentUserId, db: DbSession) -> UserResponse:
    """Return the signed-in user's profile."""
    user = db.get(User, user_id)
    if user is None:
        raise unauthorized("This account no longer exists.")
    return UserResponse(id=user.id, email=user.email, display_name=user.display_name)
