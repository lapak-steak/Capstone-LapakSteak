from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class LowStockIngredient(BaseModel):
    ingredient_id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=120)
    current_stock: float = Field(..., ge=0)
    min_stock_threshold: float = Field(..., ge=0)
    base_unit: str = Field(..., min_length=1, max_length=30)
    unit_cost: float | None = Field(default=None, ge=0)
    unit_cost_source: str | None = Field(default=None, max_length=64)


class ExpiringBatch(BaseModel):
    ingredient_id: str = Field(..., min_length=1, max_length=64)
    ingredient_name: str = Field(..., min_length=1, max_length=120)
    remaining_qty: float = Field(..., ge=0)
    base_unit: str = Field(..., min_length=1, max_length=30)
    remaining_days: int
    expiry_status: str = Field(..., min_length=1, max_length=30)


class RecentWasteItem(BaseModel):
    ingredient_id: str = Field(..., min_length=1, max_length=64)
    ingredient_name: str = Field(..., min_length=1, max_length=120)
    wasted_qty: float = Field(..., ge=0)
    base_unit: str = Field(..., min_length=1, max_length=30)


class PredictionContextItem(BaseModel):
    ingredient_id: str = Field(..., min_length=1, max_length=64)
    ingredient_name: str = Field(..., min_length=1, max_length=120)
    base_unit: str = Field(..., min_length=1, max_length=30)
    current_stock: float | None = Field(default=None, ge=0)
    predicted_usage: float = Field(..., ge=0)
    recommended_buy_qty: float = Field(..., ge=0)
    unit_cost: float | None = Field(default=None, ge=0)
    estimated_subtotal: float | None = Field(default=None, ge=0)
    price_available: bool = False
    trend_pct: float = 0.0

    @field_validator("current_stock", "predicted_usage", "recommended_buy_qty", "trend_pct", mode="before")
    @classmethod
    def _coerce_numeric(cls, value: object) -> float | None:
        if value is None:
            return None
        return float(value)


class BudgetSummary(BaseModel):
    total_items_to_buy: int = Field(0, ge=0)
    priced_items_count: int = Field(0, ge=0)
    unpriced_items_count: int = Field(0, ge=0)
    total_estimated_budget: float = Field(0.0, ge=0)
    has_unpriced_items: bool = False


class XaiRecapContext(BaseModel):
    timezone: Literal["Asia/Makassar"] = "Asia/Makassar"
    current_date_wita: date
    budget_summary: BudgetSummary | None = None
    low_stock_ingredients: list[LowStockIngredient] = Field(default_factory=list)
    expiring_batches: list[ExpiringBatch] = Field(default_factory=list)
    recent_waste_7d: list[RecentWasteItem] = Field(default_factory=list)
    predictions: list[PredictionContextItem] = Field(default_factory=list)


class XaiRecapRequest(BaseModel):
    target_date: date
    ingredient_id: str | None = Field(default=None, max_length=64)
    context: XaiRecapContext


class BulletNarrative(BaseModel):
    ingredient_id: str
    bullet_text: str


class PriorityAction(BaseModel):
    priority: Literal["high", "medium", "low"]
    title: str
    detail: str
    ingredient_id: str | None = None


class ExplanationFactor(BaseModel):
    factor_name: str
    impact: str
    direction: Literal["increase", "decrease", "neutral"]
    detail: str


class ExplanationNarrative(BaseModel):
    ingredient_id: str
    narrative: str
    factors: list[ExplanationFactor]


class RecapLLMOutput(BaseModel):
    executive_summary: str
    budget_note: str
    bullet_narratives: list[BulletNarrative]
    priority_actions: list[PriorityAction]
    explanations: list[ExplanationNarrative]


class BudgetOverview(BaseModel):
    total_items_to_buy: int = Field(..., ge=0)
    total_estimated_budget: float = Field(..., ge=0)
    has_unpriced_items: bool
    note: str


class ShoppingBullet(BaseModel):
    ingredient_id: str
    ingredient_name: str
    recommended_buy_qty: float = Field(..., ge=0)
    base_unit: str
    unit_cost: float | None
    estimated_subtotal: float | None
    price_available: bool
    bullet_text: str


class ExplanationItem(BaseModel):
    ingredient_id: str
    ingredient_name: str
    base_unit: str
    recommended_buy_qty: float = Field(..., ge=0)
    narrative: str
    factors: list[ExplanationFactor]


class RecapMetadata(BaseModel):
    model_name: str
    provider: str
    prompt_version: str
    latency_ms: int = Field(..., ge=0)


class XaiRecapResponse(BaseModel):
    executive_summary: str
    budget_overview: BudgetOverview
    shopping_bullets: list[ShoppingBullet]
    priority_actions: list[PriorityAction]
    explanations: list[ExplanationItem]
    guardrail_triggered: bool
    guardrail_reason: Literal[
        "insufficient_context", "ungrounded_claim", "out_of_domain", "schema_invalid"
    ] | None
    referenced_ingredients: list[str]
    metadata: RecapMetadata


STRICT_RECAP_JSON_SCHEMA = {
    "name": "xai_recap_output",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": [
            "executive_summary",
            "budget_note",
            "bullet_narratives",
            "priority_actions",
            "explanations",
        ],
        "properties": {
            "executive_summary": {"type": "string"},
            "budget_note": {"type": "string"},
            "bullet_narratives": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["ingredient_id", "bullet_text"],
                    "properties": {
                        "ingredient_id": {"type": "string"},
                        "bullet_text": {"type": "string"},
                    },
                },
            },
            "priority_actions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["priority", "title", "detail", "ingredient_id"],
                    "properties": {
                        "priority": {"type": "string", "enum": ["high", "medium", "low"]},
                        "title": {"type": "string"},
                        "detail": {"type": "string"},
                        "ingredient_id": {"type": "string"},
                    },
                },
            },
            "explanations": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["ingredient_id", "narrative", "factors"],
                    "properties": {
                        "ingredient_id": {"type": "string"},
                        "narrative": {"type": "string"},
                        "factors": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "additionalProperties": False,
                                "required": ["factor_name", "impact", "direction", "detail"],
                                "properties": {
                                    "factor_name": {"type": "string"},
                                    "impact": {"type": "string"},
                                    "direction": {
                                        "type": "string",
                                        "enum": ["increase", "decrease", "neutral"],
                                    },
                                    "detail": {"type": "string"},
                                },
                            },
                        },
                    },
                },
            },
        },
    },
}
