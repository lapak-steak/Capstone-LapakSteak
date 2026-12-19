from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator


SupportedImageMime = Literal["image/jpeg", "image/png", "image/webp"]


class KnownIngredient(BaseModel):
    id: UUID
    name: str = Field(..., min_length=1, max_length=120)
    base_unit: str = Field(..., min_length=1, max_length=30)


class OcrRequest(BaseModel):
    job_id: str | None = Field(default=None, max_length=64)
    receipt_id: UUID
    mime_type: SupportedImageMime
    image_base64: str | None = Field(default=None, min_length=1)
    image_url: str | None = Field(default=None, min_length=1, max_length=2048)
    known_ingredients: list[KnownIngredient] = Field(default_factory=list, max_length=500)

    @model_validator(mode="after")
    def validate_image_source(self) -> "OcrRequest":
        has_b64 = bool(self.image_base64 and self.image_base64.strip())
        has_url = bool(self.image_url and self.image_url.strip())
        if not has_b64 and not has_url:
            raise ValueError("Salah satu dari image_base64 atau image_url wajib diisi.")
        return self


class VisionExtractedItem(BaseModel):
    raw_name: str = Field(..., min_length=1, max_length=200)
    qty: float = Field(..., ge=0, allow_inf_nan=False)
    unit: str = Field(default="pcs", max_length=30)
    unit_price: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    subtotal: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    is_non_ingredient: bool = False
    confidence: float = Field(default=0.8, ge=0.0, le=1.0, allow_inf_nan=False)


class VisionExtractionOutput(BaseModel):
    is_receipt: bool
    readable: bool
    receipt_date: str | None = None
    printed_total: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    items: list[VisionExtractedItem] = Field(default_factory=list)


class OcrMatchDecision(BaseModel):
    index: int = Field(..., ge=0)
    matched_ingredient_id: str | None = None
    confidence: float = Field(default=0.5, ge=0.0, le=1.0, allow_inf_nan=False)
    normalized_qty: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    normalized_unit: str | None = Field(default=None, max_length=30)


class OcrMatchBatchOutput(BaseModel):
    matches: list[OcrMatchDecision] = Field(default_factory=list)


class OcrItemOutput(BaseModel):
    raw_name: str
    matched_ingredient_id: UUID | None = None
    matched_name: str | None = None
    qty: float = Field(..., gt=0, allow_inf_nan=False)
    unit: str = Field(..., min_length=1, max_length=30)
    unit_price: float = Field(..., ge=0, allow_inf_nan=False)
    subtotal: float = Field(..., ge=0, allow_inf_nan=False)
    confidence: float = Field(..., ge=0.0, le=1.0, allow_inf_nan=False)


class OcrMetadata(BaseModel):
    model_name: str
    provider: str
    prompt_version: str
    model_version: str
    latency_ms: int = Field(..., ge=0)


class OcrResponse(BaseModel):
    receipt_id: UUID
    receipt_date: str | None = None
    items: list[OcrItemOutput]
    total_amount: float = Field(..., ge=0, allow_inf_nan=False)
    needs_manual_review: bool
    metadata: OcrMetadata


STRICT_VISION_OCR_JSON_SCHEMA: dict[str, Any] = {
    "name": "receipt_vision_extraction",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["is_receipt", "readable", "receipt_date", "printed_total", "items"],
        "properties": {
            "is_receipt": {"type": "boolean"},
            "readable": {"type": "boolean"},
            "receipt_date": {"type": ["string", "null"]},
            "printed_total": {"type": ["number", "null"]},
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": [
                        "raw_name",
                        "qty",
                        "unit",
                        "unit_price",
                        "subtotal",
                        "is_non_ingredient",
                        "confidence",
                    ],
                    "properties": {
                        "raw_name": {"type": "string"},
                        "qty": {"type": "number"},
                        "unit": {"type": "string"},
                        "unit_price": {"type": ["number", "null"]},
                        "subtotal": {"type": ["number", "null"]},
                        "is_non_ingredient": {"type": "boolean"},
                        "confidence": {"type": "number"},
                    },
                },
            },
        },
    },
}


STRICT_OCR_MATCH_JSON_SCHEMA: dict[str, Any] = {
    "name": "receipt_ingredient_matching",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["matches"],
        "properties": {
            "matches": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": [
                        "index",
                        "matched_ingredient_id",
                        "confidence",
                        "normalized_qty",
                        "normalized_unit",
                    ],
                    "properties": {
                        "index": {"type": "integer"},
                        "matched_ingredient_id": {"type": ["string", "null"]},
                        "confidence": {"type": "number"},
                        "normalized_qty": {"type": ["number", "null"]},
                        "normalized_unit": {"type": ["string", "null"]},
                    },
                },
            },
        },
    },
}
