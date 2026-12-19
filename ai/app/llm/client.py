from dataclasses import dataclass
from functools import lru_cache
import json
import time
from typing import Any

from openai import APITimeoutError, OpenAI, RateLimitError

from app.core.config import Settings


PROVIDER_BASE_URLS = {
    "google": "https://generativelanguage.googleapis.com/v1beta/openai/",
    "groq": "https://api.groq.com/openai/v1",
}


@dataclass(frozen=True)
class LLMResult:
    ok: bool
    raw_text: str
    model_name: str
    provider: str
    latency_ms: int
    error_code: str | None = None
    error_message: str | None = None
    prompt_tokens: int = 0
    completion_tokens: int = 0


@lru_cache(maxsize=4)
def _get_client(provider: str, api_key: str) -> OpenAI:
    # ponytail: max_retries=0 prevents hidden SDK retry loops and preserves budget.
    return OpenAI(
        api_key=api_key,
        base_url=PROVIDER_BASE_URLS[provider],
        max_retries=0,
    )


def _provider_for_model(model_id: str) -> str:
    return "google" if model_id.startswith("gemini") else "groq"


def _api_key_for_provider(provider: str, settings: Settings) -> str:
    return settings.gemini_api_key if provider == "google" else settings.groq_api_key


def _classify_error(exc: Exception) -> str:
    if isinstance(exc, RateLimitError) or "429" in str(exc):
        return "UPSTREAM_RATE_LIMIT"
    if isinstance(exc, APITimeoutError) or "timeout" in str(exc).lower():
        return "MODEL_TIMEOUT"
    return "MODEL_UNAVAILABLE"


def _default_reasoning_effort(model_id: str, provider: str) -> str | None:
    lowered = model_id.lower()
    if provider == "groq" and lowered.startswith("qwen"):
        return "none"
    if provider == "groq" and "llama-4" in lowered:
        return None
    return "low"


def _call_single_provider(
    *,
    model_id: str,
    api_key: str,
    messages: list[dict[str, Any]],
    json_schema: dict[str, Any],
    timeout_s: float,
    temperature: float = 0.1,
    max_tokens: int = 900,
    reasoning_effort: str | None = "low",
) -> LLMResult:
    provider = _provider_for_model(model_id)
    if not api_key:
        return LLMResult(
            ok=False,
            raw_text="",
            model_name=model_id,
            provider=provider,
            latency_ms=0,
            error_code="MODEL_UNAVAILABLE",
            error_message=f"API key untuk provider {provider} belum dikonfigurasi.",
        )

    client = _get_client(provider, api_key)
    started = time.perf_counter()
    request_kwargs: dict[str, Any] = {
        "model": model_id,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_schema", "json_schema": json_schema},
        "timeout": timeout_s,
    }
    if reasoning_effort is not None:
        request_kwargs["reasoning_effort"] = reasoning_effort

    try:
        resp = client.chat.completions.create(**request_kwargs)
        latency_ms = max(0, round((time.perf_counter() - started) * 1000))
        usage = getattr(resp, "usage", None)
        prompt_tokens = int(getattr(usage, "prompt_tokens", 0) or 0)
        completion_tokens = int(getattr(usage, "completion_tokens", 0) or 0)
        content = (resp.choices[0].message.content or "").strip() if resp.choices else ""
        if not content:
            return LLMResult(
                ok=False,
                raw_text="",
                model_name=model_id,
                provider=provider,
                latency_ms=latency_ms,
                error_code="MODEL_UNAVAILABLE",
                error_message="Provider mengembalikan respons kosong.",
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
            )
        return LLMResult(
            ok=True,
            raw_text=content,
            model_name=model_id,
            provider=provider,
            latency_ms=latency_ms,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
        )
    except Exception as exc:
        latency_ms = max(0, round((time.perf_counter() - started) * 1000))
        return LLMResult(
            ok=False,
            raw_text="",
            model_name=model_id,
            provider=provider,
            latency_ms=latency_ms,
            error_code=_classify_error(exc),
            error_message=f"{type(exc).__name__}: {exc}",
        )


def _resolve_models(role: str, settings: Settings) -> tuple[str, str]:
    if role in ("sql", "router"):
        return settings.sql_model_id, settings.failover_sql_model_id
    if role == "ocr_vision":
        return settings.ocr_vision_model_id, settings.ocr_failover_vision_model_id
    if role == "ocr_matcher":
        return settings.ocr_matcher_model_id, settings.ocr_failover_matcher_model_id
    return settings.narrative_model_id, settings.failover_narrative_model_id


def _run_with_failover(
    *,
    primary_model: str,
    failover_model: str,
    messages: list[dict[str, Any]],
    json_schema: dict[str, Any],
    settings: Settings,
    primary_timeout_s: float,
    failover_timeout_s: float,
    total_budget_s: float,
    temperature: float = 0.1,
    max_tokens: int = 900,
) -> LLMResult:
    started = time.perf_counter()
    primary_provider = _provider_for_model(primary_model)
    clamped_primary = min(primary_timeout_s, max(1.0, total_budget_s))
    primary_result = _call_single_provider(
        model_id=primary_model,
        api_key=_api_key_for_provider(primary_provider, settings),
        messages=messages,
        json_schema=json_schema,
        timeout_s=clamped_primary,
        temperature=temperature,
        max_tokens=max_tokens,
        reasoning_effort=_default_reasoning_effort(primary_model, primary_provider),
    )
    if primary_result.ok:
        return primary_result

    elapsed = time.perf_counter() - started
    remaining_s = total_budget_s - elapsed
    if remaining_s < 2.0 or not failover_model or failover_model == primary_model:
        return primary_result

    failover_provider = _provider_for_model(failover_model)
    failover_timeout = min(failover_timeout_s, max(2.0, remaining_s - 0.5))
    failover_result = _call_single_provider(
        model_id=failover_model,
        api_key=_api_key_for_provider(failover_provider, settings),
        messages=messages,
        json_schema=json_schema,
        timeout_s=failover_timeout,
        temperature=temperature,
        max_tokens=max_tokens,
        reasoning_effort=_default_reasoning_effort(failover_model, failover_provider),
    )
    return LLMResult(
        ok=failover_result.ok,
        raw_text=failover_result.raw_text,
        model_name=failover_result.model_name,
        provider=failover_result.provider,
        latency_ms=primary_result.latency_ms + failover_result.latency_ms,
        error_code=failover_result.error_code,
        error_message=failover_result.error_message,
        prompt_tokens=primary_result.prompt_tokens + failover_result.prompt_tokens,
        completion_tokens=primary_result.completion_tokens + failover_result.completion_tokens,
    )


def call_split_llm(
    *,
    role: str,
    system_prompt: str,
    user_prompt: str,
    json_schema: dict[str, Any],
    settings: Settings,
    max_tokens: int = 900,
    primary_timeout_s: float | None = None,
    failover_timeout_s: float | None = None,
    total_budget_s: float | None = None,
) -> LLMResult:
    """Single-shot split-model call with at most one cross-provider failover."""
    primary_model, failover_model = _resolve_models(role, settings)
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]
    return _run_with_failover(
        primary_model=primary_model,
        failover_model=failover_model,
        messages=messages,
        json_schema=json_schema,
        settings=settings,
        primary_timeout_s=primary_timeout_s or settings.llm_primary_timeout_s,
        failover_timeout_s=failover_timeout_s or settings.llm_failover_timeout_s,
        total_budget_s=total_budget_s or settings.llm_total_budget_s,
        max_tokens=max_tokens,
    )


def call_vision_llm(
    *,
    system_prompt: str,
    user_prompt: str,
    mime_type: str,
    image_base64: str,
    json_schema: dict[str, Any],
    settings: Settings,
    max_tokens: int = 1600,
) -> LLMResult:
    """Multimodal vision-to-JSON call with primary Qwen on Groq and Gemini Vision failover."""
    primary_model, failover_model = _resolve_models("ocr_vision", settings)
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": system_prompt},
        {
            "role": "user",
            "content": [
                {"type": "text", "text": user_prompt},
                {
                    "type": "image_url",
                    "image_url": {"url": f"data:{mime_type};base64,{image_base64}"},
                },
            ],
        },
    ]
    return _run_with_failover(
        primary_model=primary_model,
        failover_model=failover_model,
        messages=messages,
        json_schema=json_schema,
        settings=settings,
        primary_timeout_s=settings.ocr_vision_timeout_s,
        failover_timeout_s=settings.ocr_failover_timeout_s,
        total_budget_s=settings.ocr_total_budget_s,
        temperature=0.0,
        max_tokens=max_tokens,
    )


def call_repair_once(
    *,
    model_name: str,
    system_prompt: str,
    user_prompt: str,
    bad_output: str,
    violations: list[str],
    json_schema: dict[str, Any],
    settings: Settings,
    timeout_s: float,
    max_tokens: int = 900,
) -> LLMResult:
    provider = _provider_for_model(model_name)
    repair_prompt = (
        "Output JSON sebelumnya melanggar aturan grounding berikut:\n"
        + json.dumps(violations, ensure_ascii=False)
        + "\n\nOutput sebelumnya:\n"
        + bad_output
        + "\n\nPerbaiki agar 100% patuh pada angka, kategori, arah, dan aturan bahasa Indonesia tanpa emoticon."
    )
    return _call_single_provider(
        model_id=model_name,
        api_key=_api_key_for_provider(provider, settings),
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
            {"role": "user", "content": repair_prompt},
        ],
        json_schema=json_schema,
        timeout_s=timeout_s,
        max_tokens=max_tokens,
    )


def _stream_single_provider(
    *,
    model_id: str,
    api_key: str,
    messages: list[dict[str, str]],
    timeout_s: float,
    temperature: float,
    max_tokens: int,
):
    provider = _provider_for_model(model_id)
    if not api_key:
        raise ValueError(f"API key untuk provider {provider} belum dikonfigurasi.")

    client = _get_client(provider, api_key)
    stream = client.chat.completions.create(
        model=model_id,
        messages=messages,
        temperature=temperature,
        max_tokens=max_tokens,
        stream=True,
        timeout=timeout_s,
    )
    for chunk in stream:
        choices = getattr(chunk, "choices", None) or []
        if not choices:
            continue
        delta_obj = getattr(choices[0], "delta", None)
        piece = getattr(delta_obj, "content", None) if delta_obj else None
        if piece:
            yield piece


def stream_narrative_llm(
    *,
    messages: list[dict[str, str]],
    settings: Settings,
    timeout_s: float = 18.0,
    temperature: float = 0.15,
    max_tokens: int = 1100,
):
    """Stream text tokens from Model 2 with single pre-first-token failover."""
    primary_model, failover_model = _resolve_models("narrative", settings)
    candidates = [primary_model]
    if failover_model and failover_model != primary_model:
        candidates.append(failover_model)

    last_error = "MODEL_UNAVAILABLE"
    for idx, model_id in enumerate(candidates):
        provider = _provider_for_model(model_id)
        api_key = _api_key_for_provider(provider, settings)
        if not api_key:
            last_error = f"API key untuk provider {provider} belum dikonfigurasi."
            continue
        emitted = False
        try:
            yield ("meta", {"model_name": model_id, "provider": provider, "failover": idx > 0})
            for piece in _stream_single_provider(
                model_id=model_id,
                api_key=api_key,
                messages=messages,
                timeout_s=min(timeout_s, settings.llm_primary_timeout_s + 6.0),
                temperature=temperature,
                max_tokens=max_tokens,
            ):
                emitted = True
                yield ("delta", {"delta": piece})
            if emitted:
                return
            last_error = "Provider mengembalikan stream kosong."
        except Exception as exc:
            last_error = f"{type(exc).__name__}: {exc}"
            if emitted:
                yield ("error", {"error_code": _classify_error(exc), "error_message": last_error})
                return
    yield ("error", {"error_code": "MODEL_UNAVAILABLE", "error_message": last_error})
