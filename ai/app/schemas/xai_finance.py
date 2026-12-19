from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


class CategoryBreakdown(BaseModel):
    category: str = Field(..., min_length=1, max_length=100)
    amount: float = Field(..., ge=0)
    tx_count: int = Field(..., ge=0)
    share_pct: float = Field(..., ge=0, le=100)


class PaymentMethodBreakdown(BaseModel):
    payment_method: str = Field(..., min_length=1, max_length=50)
    type: Literal["income", "expense"]
    amount: float = Field(..., ge=0)
    tx_count: int = Field(..., ge=0)
    share_pct: float = Field(..., ge=0, le=100)


class DailySummary(BaseModel):
    total_income: float = Field(..., ge=0)
    total_expense: float = Field(..., ge=0)
    net_cashflow: float
    income_tx_count: int = Field(..., ge=0)
    expense_tx_count: int = Field(..., ge=0)
    avg_income_per_tx: float = Field(..., ge=0)
    avg_expense_per_tx: float = Field(..., ge=0)
    income_by_category: list[CategoryBreakdown] = Field(default_factory=list)
    expense_by_category: list[CategoryBreakdown] = Field(default_factory=list)
    by_payment_method: list[PaymentMethodBreakdown] = Field(default_factory=list)


class Baseline7d(BaseModel):
    window_start: date
    window_end: date
    active_days_count: int = Field(..., ge=0, le=7)
    avg_daily_income: float = Field(..., ge=0)
    avg_daily_expense: float = Field(..., ge=0)
    avg_daily_net_cashflow: float
    income_delta_pct: float | None = None
    expense_delta_pct: float | None = None
    net_delta_pct: float | None = None


class XaiFinanceRequest(BaseModel):
    target_date: date
    timezone: Literal["Asia/Makassar"] = "Asia/Makassar"
    daily_summary: DailySummary
    baseline_7d: Baseline7d


class FinanceHighlight(BaseModel):
    topic: Literal["income", "expense", "net_cashflow", "payment_method", "category"]
    label: str
    value_formatted: str
    comparison_to_7d: str
    direction: Literal["up", "down", "flat"]
    detail: str


class FinanceLLMOutput(BaseModel):
    headline: str
    staff_report_summary: str
    highlights: list[FinanceHighlight]
    notes_for_owner: list[str]


class FinanceMetadata(BaseModel):
    model_name: str
    provider: str
    prompt_version: str
    latency_ms: int = Field(..., ge=0)


class XaiFinanceResponse(BaseModel):
    target_date: date
    headline: str
    staff_report_summary: str
    highlights: list[FinanceHighlight]
    notes_for_owner: list[str]
    data_status: Literal["sufficient", "sparse", "empty"]
    guardrail_triggered: bool
    guardrail_reason: Literal["insufficient_context", "ungrounded_claim", "out_of_domain", "schema_invalid"] | None
    metadata: FinanceMetadata


# Flat strict JSON Schema (no $defs/$ref) for Google Gemini & Groq strict structured mode.
STRICT_FINANCE_JSON_SCHEMA = {
    "name": "xai_finance_output",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["headline", "staff_report_summary", "highlights", "notes_for_owner"],
        "properties": {
            "headline": {"type": "string"},
            "staff_report_summary": {"type": "string"},
            "highlights": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": [
                        "topic",
                        "label",
                        "value_formatted",
                        "comparison_to_7d",
                        "direction",
                        "detail",
                    ],
                    "properties": {
                        "topic": {
                            "type": "string",
                            "enum": ["income", "expense", "net_cashflow", "payment_method", "category"],
                        },
                        "label": {"type": "string"},
                        "value_formatted": {"type": "string"},
                        "comparison_to_7d": {"type": "string"},
                        "direction": {"type": "string", "enum": ["up", "down", "flat"]},
                        "detail": {"type": "string"},
                    },
                },
            },
            "notes_for_owner": {
                "type": "array",
                "items": {"type": "string"},
            },
        },
    },
}
