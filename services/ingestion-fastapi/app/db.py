"""Database engine, session factory, and transaction helpers."""

from collections.abc import Iterator
from contextlib import contextmanager
from functools import lru_cache

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings, get_settings


def create_db_engine(settings: Settings | None = None) -> Engine:
    """Create a SQLAlchemy engine from the settings."""
    resolved = settings or get_settings()
    return create_engine(
        resolved.database_url,
        pool_pre_ping=True,
        pool_size=resolved.postgres_pool_size,
        max_overflow=resolved.postgres_max_overflow,
        connect_args={"sslmode": resolved.postgres_sslmode},
    )


@lru_cache
def get_engine() -> Engine:
    """Return the cached singleton SQLAlchemy engine."""
    return create_db_engine()


@lru_cache
def get_session_factory() -> sessionmaker[Session]:
    """Return the cached SQLAlchemy sessionmaker bound to the engine."""
    return sessionmaker(
        bind=get_engine(),
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )


@contextmanager
def session_scope(
    session_factory: sessionmaker[Session] | None = None,
) -> Iterator[Session]:
    """Provide a transactional database session that commits or rolls back."""
    factory = session_factory or get_session_factory()
    session = factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def get_db() -> Iterator[Session]:
    """FastAPI dependency yielding a transactional database session."""
    with session_scope() as session:
        yield session


def check_database_connectivity(engine: Engine | None = None) -> bool:
    """Verify PostgreSQL connectivity with a lightweight SELECT 1 probe."""
    target_engine = engine or get_engine()
    try:
        with target_engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return True
    except Exception:
        return False
