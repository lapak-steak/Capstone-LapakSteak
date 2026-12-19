import threading
from typing import Any

import httpx

from app.core.config import Settings


_CACHE_LOCK = threading.Lock()
_EMBED_CACHE: dict[tuple[str, str], list[float]] = {}
_CACHE_MAX = 64


def clear_embedding_cache() -> None:
    with _CACHE_LOCK:
        _EMBED_CACHE.clear()


def _cache_get(model_id: str, normalized_text: str) -> list[float] | None:
    with _CACHE_LOCK:
        vec = _EMBED_CACHE.get((model_id, normalized_text))
        return list(vec) if vec is not None else None


def _cache_set(model_id: str, normalized_text: str, vec: list[float]) -> None:
    with _CACHE_LOCK:
        if len(_EMBED_CACHE) >= _CACHE_MAX:
            oldest_key = next(iter(_EMBED_CACHE))
            _EMBED_CACHE.pop(oldest_key, None)
        _EMBED_CACHE[(model_id, normalized_text)] = list(vec)


def format_pgvector_literal(values: list[float]) -> str:
    return "[" + ",".join(f"{float(v):.8f}" for v in values) + "]"


def embed_query(
    text: str,
    settings: Settings,
    *,
    timeout_s: float = 5.0,
    http_post: Any = None,
) -> list[float] | None:
    """Generate a 768-dim Gemini embedding for RAG retrieval with bounded LRU caching."""
    normalized = " ".join((text or "").strip().split())
    api_key = (settings.gemini_api_key or "").strip()
    if not normalized or not api_key:
        return None

    model_id = settings.embedding_model_id or "gemini-embedding-001"
    cached = _cache_get(model_id, normalized.lower())
    if cached is not None:
        return cached

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model_id}:embedContent"
    )
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    payload = {
        "model": f"models/{model_id}",
        "content": {"parts": [{"text": normalized}]},
        "taskType": "RETRIEVAL_QUERY",
        "outputDimensionality": 768,
    }

    try:
        post_fn = http_post if http_post is not None else httpx.post
        resp = post_fn(url, headers=headers, json=payload, timeout=timeout_s)
        if getattr(resp, "status_code", 500) != 200:
            return None
        data = resp.json()
        values = data.get("embedding", {}).get("values")
        if not isinstance(values, list) or len(values) != 768:
            return None
        parsed = [float(v) for v in values]
    except Exception:
        return None

    _cache_set(model_id, normalized.lower(), parsed)
    return parsed
