from dataclasses import dataclass
from functools import lru_cache
import os
from pathlib import Path

from dotenv import load_dotenv


AI_ROOT = Path(__file__).resolve().parents[2]
for _env_path in (AI_ROOT / ".env", AI_ROOT.parent / ".env"):
    if _env_path.exists():
        load_dotenv(_env_path, override=False)


def _float_env(name: str, default: float) -> float:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        val = float(raw)
        return val if val > 0 else default
    except ValueError:
        return default


def _int_env(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        val = int(raw)
        return val if val >= 0 else default
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    internal_api_key: str
    gemini_api_key: str
    groq_api_key: str
    narrative_model_id: str
    failover_narrative_model_id: str
    sql_model_id: str
    failover_sql_model_id: str
    llm_primary_timeout_s: float
    llm_failover_timeout_s: float
    llm_total_budget_s: float
    business_timezone: str
    ai_readonly_database_url: str = ""
    timeseries_cache_ttl_s: int = 300
    embedding_model_id: str = "gemini-embedding-001"
    chat_total_budget_s: float = 24.0
    ocr_vision_model_id: str = "qwen/qwen3.8-27b"
    ocr_failover_vision_model_id: str = "gemini-3.5-flash-lite"
    ocr_matcher_model_id: str = "openai/gpt-oss-20b"
    ocr_failover_matcher_model_id: str = "gemini-3.5-flash-lite"
    ocr_vision_timeout_s: float = 16.0
    ocr_failover_timeout_s: float = 10.0
    ocr_total_budget_s: float = 27.0


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings(
        internal_api_key=os.getenv("INTERNAL_API_KEY", "").strip(),
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        groq_api_key=os.getenv("GROQ_API_KEY", "").strip(),
        narrative_model_id=os.getenv("NARRATIVE_MODEL_ID", "gemini-3.5-flash-lite").strip(),
        failover_narrative_model_id=os.getenv("FAILOVER_NARRATIVE_MODEL_ID", "openai/gpt-oss-20b").strip(),
        sql_model_id=os.getenv("SQL_MODEL_ID", "openai/gpt-oss-20b").strip(),
        failover_sql_model_id=os.getenv("FAILOVER_SQL_MODEL_ID", "gemini-3.5-flash-lite").strip(),
        llm_primary_timeout_s=_float_env("LLM_PRIMARY_TIMEOUT_S", 8.0),
        llm_failover_timeout_s=_float_env("LLM_FAILOVER_TIMEOUT_S", 8.0),
        llm_total_budget_s=_float_env("LLM_TOTAL_BUDGET_S", 20.0),
        business_timezone=os.getenv("BUSINESS_TIMEZONE", "Asia/Makassar").strip() or "Asia/Makassar",
        ai_readonly_database_url=os.getenv("AI_READONLY_DATABASE_URL", "").strip(),
        timeseries_cache_ttl_s=_int_env("TIMESERIES_CACHE_TTL_S", 300),
        embedding_model_id=os.getenv("EMBEDDING_MODEL_ID", "gemini-embedding-001").strip() or "gemini-embedding-001",
        chat_total_budget_s=_float_env("CHAT_TOTAL_BUDGET_S", 24.0),
        ocr_vision_model_id=os.getenv("OCR_VISION_MODEL_ID", "qwen/qwen3.8-27b").strip() or "qwen/qwen3.8-27b",
        ocr_failover_vision_model_id=(
            os.getenv("OCR_FAILOVER_VISION_MODEL_ID", "gemini-3.5-flash-lite").strip()
            or "gemini-3.5-flash-lite"
        ),
        ocr_matcher_model_id=os.getenv("OCR_MATCHER_MODEL_ID", "openai/gpt-oss-20b").strip() or "openai/gpt-oss-20b",
        ocr_failover_matcher_model_id=(
            os.getenv("OCR_FAILOVER_MATCHER_MODEL_ID", "gemini-3.5-flash-lite").strip()
            or "gemini-3.5-flash-lite"
        ),
        ocr_vision_timeout_s=_float_env("OCR_VISION_TIMEOUT_S", 16.0),
        ocr_failover_timeout_s=_float_env("OCR_FAILOVER_TIMEOUT_S", 10.0),
        ocr_total_budget_s=_float_env("OCR_TOTAL_BUDGET_S", 27.0),
    )
