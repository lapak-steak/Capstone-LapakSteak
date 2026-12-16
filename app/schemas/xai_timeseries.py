from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class XaiTimeseriesRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    period: Literal["weekly", "monthly"]
    analysis_type: Literal["finance", "stock_waste", "business_summary"]
    anchor_date: date | None = None
    force_refresh: bool = False


class TimeseriesWindow(BaseModel):
    current_start: date
    current_end: date
    previous_start: date
    previous_end: date


class TimeseriesKeyMetric(BaseModel):
    key: str
    label: str
    current_value: float
    previous_value: float
    delta_pct: float | None = None
    direction: Literal["up", "down", "flat"]
    unit: str


class TimeseriesSqlAudit(BaseModel):
    execution_mode: Literal["agentic_sql", "deterministic_backup_sql", "short_circuit"]
    queries_executed: int = Field(..., ge=0)
    retry_count: int = Field(..., ge=0)
    total_rows_fetched: int = Field(..., ge=0)
    db_latency_ms: int = Field(..., ge=0)
    cache_hit: bool = False


class TimeseriesMetadata(BaseModel):
    model_name: str
    provider: str
    sql_model_name: str | None = None
    sql_provider: str | None = None
    prompt_version: str
    latency_ms: int = Field(..., ge=0)
    prompt_tokens: int = Field(default=0, ge=0)
    completion_tokens: int = Field(default=0, ge=0)


class TimeseriesLLMOutput(BaseModel):
    executive_summary: str
    insights: list[str]
    recommendations: list[str]


class XaiTimeseriesResponse(BaseModel):
    period: Literal["weekly", "monthly"]
    analysis_type: Literal["finance", "stock_waste", "business_summary"]
    window: TimeseriesWindow
    executive_summary: str
    key_metrics: list[TimeseriesKeyMetric]
    insights: list[str]
    recommendations: list[str]
    data_status: Literal["sufficient", "sparse", "empty"]
    guardrail_triggered: bool
    guardrail_reason: Literal[
        "insufficient_context",
        "ungrounded_claim",
        "out_of_domain",
        "schema_invalid",
    ] | None = None
    sql_audit: TimeseriesSqlAudit
    metadata: TimeseriesMetadata


STRICT_SQL_PLAN_SCHEMA = {
    "name": "xai_timeseries_sql_plan",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["sql"],
        "properties": {
            "sql": {"type": "string"},
        },
    },
}

STRICT_TIMESERIES_NARRATIVE_SCHEMA = {
    "name": "xai_timeseries_narrative",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["executive_summary", "insights", "recommendations"],
        "properties": {
            "executive_summary": {"type": "string"},
            "insights": {
                "type": "array",
                "items": {"type": "string"},
            },
            "recommendations": {
                "type": "array",
                "items": {"type": "string"},
            },
        },
    },
}
