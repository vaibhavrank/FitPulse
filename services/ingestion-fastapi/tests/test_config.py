import pytest

from app.config import Settings

ENV_KEYS = (
    "POSTGRES_HOST",
    "POSTGRES_PORT",
    "POSTGRES_DB",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "POSTGRES_SCHEMA",
    "KAFKA_BOOTSTRAP_SERVERS",
    "KAFKA_TOPIC",
    "OUTBOX_POLL_INTERVAL_SECONDS",
    "OUTBOX_BATCH_SIZE",
)


def test_settings_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in ENV_KEYS:
        monkeypatch.delenv(key, raising=False)

    settings = Settings(_env_file=None)

    assert settings.postgres_host == "localhost"
    assert settings.postgres_port == 5432
    assert settings.postgres_db == "fitquest"
    assert settings.postgres_user == "fitquest_user"
    assert settings.postgres_password.get_secret_value() == "fitquest_pass"
    assert settings.postgres_schema == "ingestion"
    assert settings.kafka_bootstrap_servers == "localhost:9092"
    assert settings.kafka_topic == "fitquest.activities"
    assert settings.outbox_poll_interval_seconds == 1.0
    assert settings.outbox_batch_size == 100


def test_settings_load_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_HOST", "postgres")
    monkeypatch.setenv("POSTGRES_PORT", "5544")
    monkeypatch.setenv("POSTGRES_DB", "fitquest_test")
    monkeypatch.setenv("POSTGRES_USER", "test user")
    monkeypatch.setenv("POSTGRES_PASSWORD", "p@ss word")
    monkeypatch.setenv("POSTGRES_SCHEMA", "ingestion")
    monkeypatch.setenv("KAFKA_BOOTSTRAP_SERVERS", "kafka:29092")
    monkeypatch.setenv("KAFKA_TOPIC", "fitquest.activities")
    monkeypatch.setenv("OUTBOX_POLL_INTERVAL_SECONDS", "2.5")
    monkeypatch.setenv("OUTBOX_BATCH_SIZE", "250")

    settings = Settings(_env_file=None)

    assert settings.postgres_host == "postgres"
    assert settings.postgres_port == 5544
    assert settings.postgres_db == "fitquest_test"
    assert settings.postgres_user == "test user"
    assert settings.postgres_password.get_secret_value() == "p@ss word"
    assert settings.postgres_schema == "ingestion"
    assert settings.kafka_bootstrap_servers == "kafka:29092"
    assert settings.kafka_topic == "fitquest.activities"
    assert settings.outbox_poll_interval_seconds == 2.5
    assert settings.outbox_batch_size == 250
    assert settings.database_url == (
        "postgresql+psycopg://test%20user:p%40ss+word@postgres:5544/"
        "fitquest_test"
    )

