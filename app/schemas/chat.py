from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.services.chat_memory import MAX_CHAT_HISTORY_MESSAGES


ChatDomain = Literal[
    "sql_finance",
    "sql_menu_sales",
    "sql_stock_status",
    "sql_stock_flow",
    "ml_prediction",
    "rag_guidebook",
]


class ChatHistoryTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=4000)


class MlBudgetSummary(BaseModel):
    total_items_to_buy: int = Field(default=0, ge=0)
    priced_items_count: int = Field(default=0, ge=0)
    unpriced_items_count: int = Field(default=0, ge=0)
    total_estimated_budget: float = Field(default=0.0, ge=0)
    has_unpriced_items: bool = False


class MlPredictionItem(BaseModel):
    ingredient_id: str = Field(..., min_length=1, max_length=64)
    ingredient_name: str = Field(..., min_length=1, max_length=120)
    base_unit: str = Field(..., min_length=1, max_length=32)
    current_stock: float | None = Field(default=None, ge=0)
    predicted_usage: float = Field(..., ge=0)
    recommended_buy_qty: float = Field(..., ge=0)
    unit_cost: float | None = Field(default=None, ge=0)
    estimated_subtotal: float | None = Field(default=None, ge=0)
    price_available: bool = False
    expiring_soon_qty: float | None = Field(default=None, ge=0)
    reasoning: str | None = Field(default=None, max_length=500)


class MlPredictionContext(BaseModel):
    target_date: date | None = None
    prediction_source: str = Field(default="statistical_fallback", max_length=40)
    is_stale: bool = False
    budget_summary: MlBudgetSummary | None = None
    items: list[MlPredictionItem] = Field(default_factory=list, max_length=120)


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=500)
    target_date: date | None = None
    timezone: str = Field(default="Asia/Makassar", min_length=1, max_length=64)
    history: list[ChatHistoryTurn] = Field(default_factory=list, max_length=MAX_CHAT_HISTORY_MESSAGES)
    ml_prediction_context: MlPredictionContext | None = None


class IntentPlan(BaseModel):
    domains: list[ChatDomain] = Field(default_factory=list, max_length=4)
    time_window_days: int = Field(default=14, ge=1, le=365)
    sub_question: str = Field(default="", max_length=400)
    out_of_domain: bool = False
    rejection_reason: str | None = Field(default=None, max_length=120)


STRICT_INTENT_ROUTER_SCHEMA: dict[str, Any] = {
    "name": "chat_intent_plan",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "domains": {
                "type": "array",
                "items": {
                    "type": "string",
                    "enum": [
                        "sql_finance",
                        "sql_menu_sales",
                        "sql_stock_status",
                        "sql_stock_flow",
                        "ml_prediction",
                        "rag_guidebook",
                    ],
                },
            },
            "time_window_days": {"type": "integer", "minimum": 1, "maximum": 365},
            "sub_question": {"type": "string"},
            "out_of_domain": {"type": "boolean"},
            "rejection_reason": {"type": ["string", "null"]},
        },
        "required": [
            "domains",
            "time_window_days",
            "sub_question",
            "out_of_domain",
            "rejection_reason",
        ],
    },
}

STRICT_CHAT_SQL_SCHEMA: dict[str, Any] = {
    "name": "chat_sql_plan",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "sql": {"type": "string"},
            "purpose": {"type": "string"},
        },
        "required": ["sql", "purpose"],
    },
}
