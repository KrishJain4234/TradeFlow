from urllib.parse import parse_qs, urlparse
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker, DeclarativeBase
from app.core.config import settings


def normalize_database_url(url: str) -> str:
    scheme, separator, remainder = url.partition("://")
    if separator:
        normalized_scheme = scheme.lower()
        if normalized_scheme in {"postgres", "postgresql", "postgresql+psycopg"}:
            return f"postgresql+psycopg2://{remainder}"
    return url


db_url = normalize_database_url(settings.DATABASE_URL)

parsed = urlparse(db_url)
host = (parsed.hostname or "").lower()
query_params = parse_qs(parsed.query)

connect_args = {}
if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
elif (host.endswith(".supabase.co") or host.endswith(".supabase.com")) and "sslmode" not in query_params:
    connect_args = {"sslmode": "require"}

engine = create_engine(db_url, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def ensure_algorithm_strategy_code_column(bind: Engine = engine) -> None:
    if bind.dialect.name == "postgresql":
        with bind.begin() as connection:
            connection.execute(text("ALTER TABLE algorithms ADD COLUMN IF NOT EXISTS strategy_code TEXT"))
        return

    with bind.begin() as connection:
        inspector = inspect(connection)
        if inspector.has_table("algorithms") and "strategy_code" not in {
            column["name"] for column in inspector.get_columns("algorithms")
        }:
            connection.execute(text("ALTER TABLE algorithms ADD COLUMN strategy_code TEXT"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
