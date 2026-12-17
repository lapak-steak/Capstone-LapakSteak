from typing import Any, Callable

from app.core.config import Settings
from app.db.readonly import execute_readonly_query
from app.llm.embeddings import embed_query, format_pgvector_literal


SEARCH_GUIDEBOOK_SQL = (
    "SELECT source_key, feature_area, title, content, vector_score, fts_score, hybrid_score "
    "FROM public.fn_ai_search_guidebook(%s::vector, %s, %s)"
)


def retrieve_guidebook_chunks(
    query: str,
    settings: Settings,
    *,
    limit: int = 4,
    embedder: Callable[[str, Settings], list[float] | None] | None = None,
    query_executor: Callable[[str, tuple[Any, ...] | list[Any] | None], tuple[list[dict[str, Any]], int]] | None = None,
) -> dict[str, Any]:
    """Retrieve matching guidebook chunks from Supabase pgvector via fn_ai_search_guidebook."""
    clean_query = (query or "").strip()
    if not clean_query:
        return {"ok": False, "chunks": [], "latency_ms": 0, "reason": "empty_query"}

    embed_fn = embedder or embed_query
    vector = embed_fn(clean_query, settings)
    if not vector or len(vector) != 768:
        return {"ok": False, "chunks": [], "latency_ms": 0, "reason": "embedding_unavailable"}

    exec_fn = query_executor or (
        lambda sql, params=None: execute_readonly_query(
            settings.ai_readonly_database_url, sql, params, timeout_ms=3000
        )
    )
    vec_literal = format_pgvector_literal(vector)
    safe_limit = max(1, min(6, int(limit)))

    try:
        rows, latency_ms = exec_fn(SEARCH_GUIDEBOOK_SQL, (vec_literal, clean_query, safe_limit))
        return {
            "ok": True,
            "chunks": rows,
            "latency_ms": latency_ms,
            "reason": None if rows else "no_matching_chunks",
        }
    except Exception:
        return {"ok": False, "chunks": [], "latency_ms": 0, "reason": "rag_query_failed"}
