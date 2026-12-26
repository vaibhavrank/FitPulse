"""Password hashing and token helpers."""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError

from app.config import Settings

JWT_ALGORITHM = "HS256"
JWT_ISSUER = "fitquest-ingestion"

# OWASP's minimum Argon2id settings: 19 MiB of memory, two passes.
_hasher = PasswordHasher(time_cost=2, memory_cost=19 * 1024, parallelism=1)
# Checked when the account does not exist, so both cases take equally long.
_UNKNOWN_USER_HASH = _hasher.hash(secrets.token_urlsafe())


class InvalidTokenError(Exception):
    """Raised when a token is malformed, forged or expired."""


def hash_password(password: str) -> str:
    """Hash a password with Argon2id."""
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    """Check a password; pass None when the account does not exist."""
    try:
        _hasher.verify(password_hash or _UNKNOWN_USER_HASH, password)
    except VerificationError:
        return False
    return password_hash is not None


def create_access_token(user_id: uuid.UUID, settings: Settings) -> str:
    """Issue a short-lived JWT that both services accept."""
    now = datetime.now(UTC)
    claims = {
        "iss": JWT_ISSUER,
        "sub": str(user_id),
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(
        claims, settings.jwt_secret.get_secret_value(), algorithm=JWT_ALGORITHM
    )


def decode_access_token(token: str, settings: Settings) -> uuid.UUID:
    """Verify an access token and return its user ID."""
    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[JWT_ALGORITHM],
            issuer=JWT_ISSUER,
            options={"require": ["exp", "iss", "sub"]},
        )
        return uuid.UUID(claims["sub"])
    except (jwt.InvalidTokenError, ValueError) as exc:
        raise InvalidTokenError from exc


def create_refresh_token(session_id: uuid.UUID) -> str:
    """Create a random refresh token that names the session it belongs to."""
    return f"{session_id}.{secrets.token_urlsafe(32)}"


def refresh_token_session_id(token: str) -> uuid.UUID:
    """Return the session ID a refresh token names, without verifying it."""
    try:
        return uuid.UUID(token.partition(".")[0])
    except ValueError as exc:
        raise InvalidTokenError from exc


def hash_refresh_token(token: str) -> str:
    """Hash a refresh token for storage; it is random, so a fast hash is enough."""
    return hashlib.sha256(token.encode()).hexdigest()
