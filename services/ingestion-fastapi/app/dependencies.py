"""Shared FastAPI dependencies."""

import uuid
from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import session_scope
from app.security import InvalidTokenError, decode_access_token

_bearer = HTTPBearer(auto_error=False)


def get_db_session(request: Request) -> Iterator[Session]:
    """Yield a transactional SQLAlchemy session bound to app state."""
    factory = getattr(request.app.state, "session_factory", None)
    with session_scope(factory) as session:
        yield session


def get_app_settings(request: Request) -> Settings:
    """Resolve Settings from app state with fallback to cached settings."""
    app_settings = getattr(request.app.state, "settings", None)
    if isinstance(app_settings, Settings):
        return app_settings
    return get_settings()


DbSession = Annotated[Session, Depends(get_db_session)]
AppSettings = Annotated[Settings, Depends(get_app_settings)]


def unauthorized(detail: str) -> HTTPException:
    """Build a 401 response that names the expected authentication scheme."""
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user_id(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    settings: AppSettings,
) -> uuid.UUID:
    """Return the signed-in user's ID from a verified access token."""
    if credentials is None:
        raise unauthorized("Sign in to use this endpoint.")
    try:
        return decode_access_token(credentials.credentials, settings)
    except InvalidTokenError:
        raise unauthorized("Access token is invalid or expired.") from None


CurrentUserId = Annotated[uuid.UUID, Depends(get_current_user_id)]
