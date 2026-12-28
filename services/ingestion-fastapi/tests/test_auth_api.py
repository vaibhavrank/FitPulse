"""API tests for accounts, sessions, squads and XP rules."""

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.main import create_app
from app.models import AuthSession, User
from app.producer import KafkaProducerWrapper
from app.schemas import ActivityType
from app.xp import calculate_xp
from tests.conftest import InMemoryKafkaProducer, create_squad, sign_up

ACCOUNT = {
    "email": "Asha@Example.com",
    "password": "correct horse",
    "display_name": " Asha ",
}


@pytest.fixture
def settings() -> Settings:
    return Settings(
        _env_file=None,
        outbox_poll_interval_seconds=60.0,
    )


@pytest.fixture
def client(
    settings: Settings,
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> Iterator[TestClient]:
    app = create_app(
        settings=settings,
        producer=KafkaProducerWrapper(settings=settings, producer=fake_kafka_producer),
        session_factory=sqlite_session_factory,
    )
    with TestClient(app) as test_client:
        yield test_client


def _register(client: TestClient) -> dict[str, str]:
    response = client.post("/api/v1/auth/register", json=ACCOUNT)
    assert response.status_code == 201
    tokens: dict[str, str] = response.json()
    return tokens


def _refresh(client: TestClient, token: str) -> tuple[int, str]:
    response = client.post("/api/v1/auth/refresh", json={"refresh_token": token})
    return response.status_code, response.json().get("refresh_token", "")


def _me_status(client: TestClient, access_token: str) -> int:
    headers = {"Authorization": f"Bearer {access_token}"}
    return client.get("/api/v1/auth/me", headers=headers).status_code


def test_register_login_and_profile(
    client: TestClient, sqlite_session_factory: sessionmaker[Session]
) -> None:
    _register(client)
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "asha@example.COM", "password": ACCOUNT["password"]},
    )
    assert login.status_code == 200
    profile = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {login.json()['access_token']}"},
    ).json()
    assert profile["email"] == "asha@example.com"
    assert profile["display_name"] == "Asha"

    with sqlite_session_factory() as session:
        stored = session.scalars(select(User)).one().password_hash
        assert stored.startswith("$argon2id$")
        hashes = session.scalars(select(AuthSession.token_hash)).all()
        assert login.json()["refresh_token"] not in hashes


def test_register_rejects_duplicates_and_weak_details(client: TestClient) -> None:
    _register(client)
    url = "/api/v1/auth/register"
    same = client.post(url, json={**ACCOUNT, "email": "asha@example.com"})
    assert same.status_code == 409
    for bad in (
        {"email": "not-an-email"},
        {"password": "short"},
        {"display_name": "   "},
        {"display_name": "nul\x00byte"},
    ):
        payload = {**ACCOUNT, "email": "new@example.com", **bad}
        assert client.post(url, json=payload).status_code == 422


def test_login_does_not_reveal_which_part_is_wrong(client: TestClient) -> None:
    _register(client)
    url = "/api/v1/auth/login"
    wrong_password = client.post(
        url, json={"email": ACCOUNT["email"], "password": "wrong"}
    )
    unknown_user = client.post(
        url, json={"email": "nobody@example.com", "password": "wrong"}
    )
    assert wrong_password.status_code == unknown_user.status_code == 401
    assert wrong_password.json() == unknown_user.json()


def test_access_token_must_be_current_and_signed_by_us(
    client: TestClient, settings: Settings
) -> None:
    good = jwt.decode(
        _register(client)["access_token"], options={"verify_signature": False}
    )
    secret = settings.jwt_secret.get_secret_value()
    past = datetime.now(UTC) - timedelta(seconds=1)

    assert _me_status(client, jwt.encode(good, secret, "HS256")) == 200
    for claims, key, algorithm in (
        ({**good, "exp": past}, secret, "HS256"),
        (good, "x" * 32, "HS256"),
        (good, "", "none"),
        ({**good, "iss": "someone-else"}, secret, "HS256"),
        ({**good, "sub": "not-a-uuid"}, secret, "HS256"),
        ({k: v for k, v in good.items() if k != "exp"}, secret, "HS256"),
    ):
        assert _me_status(client, jwt.encode(claims, key, algorithm)) == 401


def test_refresh_rotates_and_reuse_ends_the_session(
    client: TestClient, sqlite_session_factory: sessionmaker[Session]
) -> None:
    first = _register(client)["refresh_token"]
    status, lost = _refresh(client, first)
    assert status == 200

    # The response was lost, so the phone repeats the request in time.
    status, second = _refresh(client, first)
    assert status == 200
    assert second not in {first, lost}

    # Much later, the same old token can only be a stolen copy.
    with sqlite_session_factory() as session:
        long_ago = datetime.now(UTC) - timedelta(minutes=5)
        session.execute(update(AuthSession).values(rotated_at=long_ago))
        session.commit()
    assert _refresh(client, first)[0] == 401
    assert _refresh(client, second)[0] == 401


def test_refresh_rejects_expired_and_malformed_tokens(
    client: TestClient, sqlite_session_factory: sessionmaker[Session]
) -> None:
    token = _register(client)["refresh_token"]
    for bad in ("", "nonsense", f"{uuid.uuid4()}.unknown"):
        assert _refresh(client, bad)[0] == 401
    with sqlite_session_factory() as session:
        session.execute(update(AuthSession).values(expires_at=datetime.now(UTC)))
        session.commit()
    assert _refresh(client, token)[0] == 401


def test_logout_ends_only_that_session(client: TestClient) -> None:
    phone = _register(client)["refresh_token"]
    laptop = client.post(
        "/api/v1/auth/login",
        json={"email": ACCOUNT["email"], "password": ACCOUNT["password"]},
    ).json()["refresh_token"]

    response = client.post("/api/v1/auth/logout", json={"refresh_token": phone})
    assert response.status_code == 204
    assert _refresh(client, phone)[0] == 401
    assert _refresh(client, laptop)[0] == 200


def test_squads_are_joined_by_invite_code(client: TestClient) -> None:
    owner, friend = sign_up(client), sign_up(client)
    squad = create_squad(client, owner)
    assert client.get("/api/v1/squads", headers=friend).json() == []

    code = {"invite_code": squad["invite_code"].lower()}
    for _ in range(2):
        joined = client.post("/api/v1/squads/join", json=code, headers=friend)
        assert joined.status_code == 200
        assert joined.json() == squad
    assert client.get("/api/v1/squads", headers=friend).json() == [squad]

    members = f"/api/v1/squads/{squad['id']}/members"
    ids = [
        client.get("/api/v1/auth/me", headers=h).json()["id"] for h in (owner, friend)
    ]
    assert client.get(members, headers=friend).json() == [
        {"user_id": user_id, "display_name": "Asha"} for user_id in ids
    ]
    assert client.get(members, headers=sign_up(client)).status_code == 403

    unknown = client.post(
        "/api/v1/squads/join", json={"invite_code": "WRONG"}, headers=friend
    )
    assert unknown.status_code == 404
    assert client.get("/api/v1/squads").status_code == 401


@pytest.mark.parametrize(
    ("activity_type", "distance", "duration", "xp"),
    [
        (ActivityType.RUN, 5240.5, 1680, 524),
        (ActivityType.WALK, 9.9, 60, 0),
        (ActivityType.CYCLING, 12_000, 1800, 400),
        (ActivityType.HIIT, 0, 1800, 300),
    ],
)
def test_xp_rules_by_distance_and_time(
    activity_type: ActivityType, distance: float, duration: int, xp: int
) -> None:
    assert calculate_xp(activity_type, distance, duration) == xp


def test_stairs_earn_xp_by_floor() -> None:
    assert calculate_xp(ActivityType.STAIRS, 0, 156, 6) == 30


def test_settings_refuse_a_missing_or_short_signing_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("JWT_SECRET")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)
    monkeypatch.setenv("JWT_SECRET", "too-short")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)
