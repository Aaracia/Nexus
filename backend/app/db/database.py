from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings

_IS_SQLITE = "sqlite" in settings.DATABASE_URL

engine = create_async_engine(
    settings.DATABASE_URL,
    echo=False,
    connect_args={"check_same_thread": False} if _IS_SQLITE else {},
)

if _IS_SQLITE:
    # A playbook step easily has a dozen+ tool executions writing findings
    # concurrently, which was hitting SQLite's single-writer limit hard
    # ("database is locked" errors — confirmed causing dropped findings
    # during a real scan). WAL lets readers proceed while a write is in
    # progress instead of blocking on the same lock, and busy_timeout makes
    # a connection retry for a few seconds instead of failing instantly on
    # the remaining write-vs-write contention.
    @event.listens_for(engine.sync_engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()

async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    """FastAPI dependency that yields an async database session."""
    async with async_session() as session:
        try:
            yield session
        finally:
            await session.close()


async def init_db():
    """Create all tables on startup."""
    async with engine.begin() as conn:
        from app.models.db import Investigation, GraphNode, GraphEdge, AuditLog  # noqa: F401

        await conn.run_sync(Base.metadata.create_all)
