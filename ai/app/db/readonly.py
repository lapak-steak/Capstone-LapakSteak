from datetime import date, datetime
from decimal import Decimal
import threading
import time
from typing import Any

import psycopg2
from psycopg2.extras import RealDictCursor
from psycopg2.pool import ThreadedConnectionPool

from app.core.errors import AppError


_POOLS: dict[str, ThreadedConnectionPool] = {}
_POOL_LOCK = threading.Lock()


def _get_pool(dsn: str) -> ThreadedConnectionPool:
    with _POOL_LOCK:
        pool = _POOLS.get(dsn)
        if pool is None or pool.closed:
            pool = ThreadedConnectionPool(
                minconn=1,
                maxconn=5,
                dsn=dsn,
                connect_timeout=5,
            )
            _POOLS[dsn] = pool
        return pool


def _normalize_value(val: Any) -> Any:
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, (date, datetime)):
        return val.isoformat()
    return val


def _normalize_row(row: dict[str, Any]) -> dict[str, Any]:
    return {str(k): _normalize_value(v) for k, v in row.items()}


def execute_readonly_query(
    dsn: str,
    sql: str,
    params: tuple[Any, ...] | list[Any] | None = None,
    *,
    timeout_ms: int = 3000,
) -> tuple[list[dict[str, Any]], int]:
    """Execute a read-only PostgreSQL query via pooled connection with statement_timeout."""
    clean_dsn = (dsn or "").strip()
    if not clean_dsn:
        raise AppError(
            status_code=503,
            code="MODEL_UNAVAILABLE",
            message="Koneksi database read-only AI belum dikonfigurasi.",
        )

    safe_timeout_ms = max(500, min(10000, int(timeout_ms)))
    pool = _get_pool(clean_dsn)
    conn = pool.getconn()
    started = time.perf_counter()
    broken = False
    try:
        conn.set_session(readonly=True, autocommit=False)
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(f"SET LOCAL statement_timeout = {safe_timeout_ms}")
            cur.execute(sql, params)
            fetched = cur.fetchall()
        rows = [_normalize_row(dict(r)) for r in fetched]
        latency_ms = max(0, round((time.perf_counter() - started) * 1000))
        return rows, latency_ms
    except psycopg2.Error:
        broken = bool(conn.closed)
        raise
    finally:
        try:
            if not conn.closed:
                conn.rollback()
        except Exception:
            broken = True
        pool.putconn(conn, close=broken)
