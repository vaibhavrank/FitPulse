from functools import lru_cache
from urllib.parse import quote, quote_plus

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    postgres_host: str = "localhost"
    postgres_port: int = 5432
    postgres_db: str = "fitquest"
    postgres_user: str = "fitquest_user"
    postgres_password: SecretStr = SecretStr("fitquest_pass")
    postgres_schema: str = "ingestion"

    kafka_bootstrap_servers: str = "localhost:9092"
    kafka_topic: str = "fitquest.activities"
    kafka_territories_topic: str = "fitquest.territories"
    kafka_challenges_topic: str = "fitquest.challenges"
    kafka_members_topic: str = "fitquest.members"

    outbox_poll_interval_seconds: float = Field(default=1.0, gt=0)
    outbox_batch_size: int = Field(default=100, gt=0)

    # Shared with the scoring service. Required, so that no deployment can start
    # with a publicly known signing key.
    jwt_secret: SecretStr = Field(min_length=32)
    access_token_minutes: int = Field(default=15, gt=0)
    refresh_token_days: int = Field(default=30, gt=0)

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    @property
    def database_url(self) -> str:
        user = quote(self.postgres_user, safe="")
        password = quote_plus(self.postgres_password.get_secret_value())
        return (
            f"postgresql+psycopg://{user}:{password}@"
            f"{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]

