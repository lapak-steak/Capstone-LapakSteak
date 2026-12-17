from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator


Quantity = Annotated[float, Field(ge=0, le=1e12, allow_inf_nan=False)]
PredictionSource = Literal["ai_model", "statistical_fallback"]


class DailyUsage(BaseModel):
    date: date
    used_qty: Quantity
    wasted_qty: Quantity = 0
    in_qty: Quantity = 0


class IngredientInput(BaseModel):
    ingredient_id: UUID
    name: str = Field(min_length=1, max_length=120)
    base_unit: str = Field(min_length=1, max_length=30)
    ds_code: str | None = Field(default=None, max_length=20)
    shelf_life_days: int = Field(ge=1)
    min_stock_threshold: Quantity
    current_stock: Quantity
    expiring_soon_qty: Quantity
    default_unit_cost: Quantity | None = None
    daily_history: list[DailyUsage] = Field(max_length=56)

    @model_validator(mode="after")
    def unique_dates(self):
        if len({row.date for row in self.daily_history}) != len(self.daily_history):
            raise ValueError("Tanggal histori bahan harus unik")
        return self


class PredictRequest(BaseModel):
    target_date: date
    timezone: Literal["Asia/Makassar"]
    history_through: date | None = None
    ingredients: list[IngredientInput]

    @model_validator(mode="after")
    def validate_history(self):
        if len({item.ingredient_id for item in self.ingredients}) != len(self.ingredients):
            raise ValueError("ID bahan harus unik")
        if self.history_through is not None and self.history_through >= self.target_date:
            raise ValueError("Batas histori harus sebelum tanggal target")
        return self


class Recommendation(BaseModel):
    ingredient_id: UUID
    ingredient_name: str
    base_unit: str
    predicted_usage: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    recommended_buy_qty: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    prediction_source: PredictionSource
    fallback_reason: str | None = None
    reasoning: str


class PredictionMetadata(BaseModel):
    model_name: str
    provider: str
    model_version: str
    latency_ms: int = Field(ge=0)
    ml_items: int = Field(ge=0)
    fallback_items: int = Field(ge=0)


class PredictResponse(BaseModel):
    target_date: date
    recommendations: list[Recommendation]
    metadata: PredictionMetadata
