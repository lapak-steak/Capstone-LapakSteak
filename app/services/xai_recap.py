import json
import re
import time
from typing import Callable

from pydantic import ValidationError

from app.core.config import Settings
from app.guardrails.text_grounding import (
    contains_emoji,
    find_english_leaks,
    find_external_causes,
    find_prompt_injection,
    find_ungrounded_numbers,
    format_id_date,
    format_pct,
    format_qty,
    format_rp,
)
from app.llm.client import LLMResult, call_repair_once, call_split_llm
from app.prompts.xai_recap import PROMPT_VERSION, SYSTEM_PROMPT, build_user_prompt
from app.schemas.xai_recap import (
    STRICT_RECAP_JSON_SCHEMA,
    BudgetOverview,
    BudgetSummary,
    ExplanationFactor,
    ExplanationItem,
    LowStockIngredient,
    PredictionContextItem,
    PriorityAction,
    RecapLLMOutput,
    RecapMetadata,
    ShoppingBullet,
    XaiRecapRequest,
    XaiRecapResponse,
)


RP_AMOUNT_RE = re.compile(r"\bRp\s*-?\d", flags=re.IGNORECASE)

COMMON_CULINARY_NOUNS = (
    "salmon",
    "wagyu",
    "sirloin",
    "tenderloin",
    "ribeye",
    "kentang",
    "buncis",
    "tomat",
    "ayam",
    "daging",
    "sapi",
    "wortel",
    "jagung",
    "bawang",
    "keju",
    "mentega",
    "saus",
    "minyak",
    "brokoli",
    "udang",
    "cumi",
    "bebek",
    "kambing",
)


def _target_predictions(req: XaiRecapRequest) -> list[PredictionContextItem]:
    preds = req.context.predictions
    if req.ingredient_id:
        return [item for item in preds if item.ingredient_id == req.ingredient_id]
    return preds


def _resolve_budget_summary(
    req: XaiRecapRequest,
    target_preds: list[PredictionContextItem],
) -> BudgetSummary:
    if req.context.budget_summary is not None and not req.ingredient_id:
        return req.context.budget_summary

    buy_items = [item for item in target_preds if item.recommended_buy_qty > 0]
    priced = [item for item in buy_items if item.price_available and item.estimated_subtotal is not None]
    unpriced_count = len(buy_items) - len(priced)
    total_budget = round(sum(item.estimated_subtotal or 0.0 for item in priced), 2)
    return BudgetSummary(
        total_items_to_buy=len(buy_items),
        priced_items_count=len(priced),
        unpriced_items_count=unpriced_count,
        total_estimated_budget=total_budget,
        has_unpriced_items=unpriced_count > 0,
    )


def _allowed_entities(req: XaiRecapRequest) -> tuple[set[str], set[str]]:
    ctx = req.context
    names: set[str] = set()
    ids: set[str] = set()
    for item in ctx.low_stock_ingredients:
        ids.add(item.ingredient_id)
        names.add(item.name.strip().lower())
    for item in ctx.expiring_batches:
        ids.add(item.ingredient_id)
        names.add(item.ingredient_name.strip().lower())
    for item in ctx.recent_waste_7d:
        ids.add(item.ingredient_id)
        names.add(item.ingredient_name.strip().lower())
    for item in ctx.predictions:
        ids.add(item.ingredient_id)
        names.add(item.ingredient_name.strip().lower())
    return ids, {n for n in names if n}


def _allowed_numbers(req: XaiRecapRequest, budget: BudgetSummary) -> set[float]:
    ctx = req.context
    raw: list[float] = [
        7.0,
        float(budget.total_items_to_buy),
        float(budget.priced_items_count),
        float(budget.unpriced_items_count),
        budget.total_estimated_budget,
    ]
    for item in ctx.low_stock_ingredients:
        raw.extend([item.current_stock, item.min_stock_threshold])
        if item.unit_cost is not None:
            raw.append(item.unit_cost)
    for item in ctx.expiring_batches:
        raw.extend([item.remaining_qty, float(item.remaining_days)])
    for item in ctx.recent_waste_7d:
        raw.append(item.wasted_qty)
    for item in ctx.predictions:
        raw.extend([item.predicted_usage, item.recommended_buy_qty, item.trend_pct])
        if item.current_stock is not None:
            raw.append(item.current_stock)
        if item.unit_cost is not None:
            raw.append(item.unit_cost)
        if item.estimated_subtotal is not None:
            raw.append(item.estimated_subtotal)

    allowed: set[float] = set()
    for val in raw:
        allowed.add(float(val))
        allowed.add(abs(float(val)))
    return allowed


def _find_ungrounded_nouns(text: str, allowed_names: set[str]) -> list[str]:
    lowered = (text or "").lower()
    hits: list[str] = []
    for noun in COMMON_CULINARY_NOUNS:
        if any(noun in name for name in allowed_names):
            continue
        if re.search(rf"\b{re.escape(noun)}\b", lowered):
            hits.append(noun)
    return hits


def _default_bullet_text(
    pred: PredictionContextItem,
    low_item: LowStockIngredient | None,
) -> str:
    qty_str = format_qty(pred.recommended_buy_qty)
    usage_str = format_qty(pred.predicted_usage)
    trend_sign = "+" if pred.trend_pct > 0 else ""
    trend_word = "naik" if pred.trend_pct > 0 else ("turun" if pred.trend_pct < 0 else "stabil")

    if pred.price_available and pred.unit_cost is not None and pred.estimated_subtotal is not None:
        price_part = (
            f"beli {qty_str} {pred.base_unit} x {format_rp(pred.unit_cost)}/{pred.base_unit} "
            f"= {format_rp(pred.estimated_subtotal)}"
        )
    else:
        price_part = f"beli {qty_str} {pred.base_unit} (Harga belum tersedia)"

    reason_parts = [f"perkiraan pemakaian {usage_str} {pred.base_unit} (tren {trend_word} {trend_sign}{format_pct(pred.trend_pct)})"]
    if low_item is not None:
        reason_parts.append(
            f"stok saat ini {format_qty(low_item.current_stock)} {low_item.base_unit} di bawah batas minimum {format_qty(low_item.min_stock_threshold)} {low_item.base_unit}"
        )
    elif pred.current_stock is not None:
        reason_parts.append(f"stok saat ini {format_qty(pred.current_stock)} {pred.base_unit}")
    return f"{pred.ingredient_name}: {price_part} — {', '.join(reason_parts)}."


def verify_recap_output(
    raw_text: str,
    req: XaiRecapRequest,
    budget: BudgetSummary,
) -> tuple[bool, RecapLLMOutput | None, list[str], str | None]:
    if not raw_text or not raw_text.strip():
        return False, None, ["empty_response"], "schema_invalid"

    try:
        parsed = RecapLLMOutput.model_validate_json(raw_text)
    except (ValidationError, json.JSONDecodeError) as exc:
        return False, None, [f"schema_error:{type(exc).__name__}"], "schema_invalid"

    allowed_ids, allowed_names = _allowed_entities(req)
    pred_by_id = {item.ingredient_id: item for item in req.context.predictions}

    texts = [
        parsed.executive_summary,
        parsed.budget_note,
        *(b.bullet_text for b in parsed.bullet_narratives),
        *(f"{a.title} {a.detail}" for a in parsed.priority_actions),
        *(
            f"{e.narrative} " + " ".join(f"{f.factor_name} {f.impact} {f.detail}" for f in e.factors)
            for e in parsed.explanations
        ),
    ]
    full_text = " ".join(texts)

    failures: list[str] = []
    out_of_domain = False

    if contains_emoji(full_text):
        failures.append("contains_emoji")

    ext_hits = find_external_causes(full_text, " ".join(sorted(allowed_names)))
    if ext_hits:
        failures.append(f"external_cause:{ext_hits}")
        out_of_domain = True

    eng_hits = find_english_leaks(full_text)
    if eng_hits:
        failures.append(f"english_leak:{eng_hits[:5]}")
        out_of_domain = True

    bad_nums = find_ungrounded_numbers(full_text, _allowed_numbers(req, budget))
    if bad_nums:
        failures.append(f"ungrounded_numbers:{bad_nums[:5]}")

    bad_nouns = _find_ungrounded_nouns(full_text, allowed_names)
    if bad_nouns:
        failures.append(f"ungrounded_entities:{bad_nouns[:5]}")

    for b in parsed.bullet_narratives:
        if b.ingredient_id not in allowed_ids:
            failures.append(f"unknown_bullet_id:{b.ingredient_id}")
        pred = pred_by_id.get(b.ingredient_id)
        if pred and (not pred.price_available or pred.unit_cost is None) and RP_AMOUNT_RE.search(b.bullet_text):
            failures.append(f"null_price_violation:{pred.ingredient_name}")

    for a in parsed.priority_actions:
        if a.ingredient_id and a.ingredient_id not in allowed_ids:
            failures.append(f"unknown_action_id:{a.ingredient_id}")

    for e in parsed.explanations:
        if e.ingredient_id not in allowed_ids:
            failures.append(f"unknown_explanation_id:{e.ingredient_id}")
            continue
        pred = pred_by_id.get(e.ingredient_id)
        if pred:
            if (not pred.price_available or pred.unit_cost is None) and RP_AMOUNT_RE.search(e.narrative):
                failures.append(f"null_price_violation:{pred.ingredient_name}")
            for f in e.factors:
                if "tren" in f.factor_name.lower():
                    if pred.trend_pct > 0.01 and f.direction == "decrease":
                        failures.append(f"direction_mismatch:{pred.ingredient_name}")
                    elif pred.trend_pct < -0.01 and f.direction == "increase":
                        failures.append(f"direction_mismatch:{pred.ingredient_name}")

    if not failures:
        return True, parsed, [], None
    return False, parsed, failures, ("out_of_domain" if out_of_domain else "ungrounded_claim")


def _build_pinned_response(
    req: XaiRecapRequest,
    *,
    budget: BudgetSummary,
    executive_summary: str,
    budget_note: str,
    bullet_text_by_id: dict[str, str],
    priority_actions: list[PriorityAction],
    explanation_by_id: dict[str, tuple[str, list[ExplanationFactor]]],
    guardrail_triggered: bool,
    guardrail_reason: str | None,
    latency_ms: int,
    model_name: str,
    provider: str,
) -> XaiRecapResponse:
    ctx = req.context
    target_preds = _target_predictions(req)
    low_by_id = {item.ingredient_id: item for item in ctx.low_stock_ingredients}
    waste_by_id = {item.ingredient_id: item for item in ctx.recent_waste_7d}
    pred_by_id = {item.ingredient_id: item for item in ctx.predictions}

    buy_preds = sorted(
        (p for p in target_preds if p.recommended_buy_qty > 0),
        key=lambda item: item.recommended_buy_qty,
        reverse=True,
    )

    shopping_bullets: list[ShoppingBullet] = []
    referenced: set[str] = set()
    for pred in buy_preds:
        referenced.add(pred.ingredient_name)
        is_priced = bool(pred.price_available and pred.unit_cost is not None and pred.estimated_subtotal is not None)
        shopping_bullets.append(
            ShoppingBullet(
                ingredient_id=pred.ingredient_id,
                ingredient_name=pred.ingredient_name,
                recommended_buy_qty=round(pred.recommended_buy_qty, 3),
                base_unit=pred.base_unit,
                unit_cost=round(pred.unit_cost, 2) if is_priced else None,
                estimated_subtotal=round(pred.estimated_subtotal, 2) if is_priced else None,
                price_available=is_priced,
                bullet_text=bullet_text_by_id.get(pred.ingredient_id)
                or _default_bullet_text(pred, low_by_id.get(pred.ingredient_id)),
            )
        )

    for action in priority_actions:
        if action.ingredient_id and action.ingredient_id in pred_by_id:
            referenced.add(pred_by_id[action.ingredient_id].ingredient_name)

    sorted_preds = sorted(target_preds, key=lambda item: item.recommended_buy_qty, reverse=True)
    explain_preds = sorted_preds if req.ingredient_id else sorted_preds[:6]

    explanations: list[ExplanationItem] = []
    for pred in explain_preds:
        referenced.add(pred.ingredient_name)
        custom = explanation_by_id.get(pred.ingredient_id)
        if custom:
            narrative, factors = custom
        else:
            narrative, factors = _default_explanation(
                req.target_date,
                pred,
                low_by_id.get(pred.ingredient_id),
                waste_by_id.get(pred.ingredient_id),
            )
        explanations.append(
            ExplanationItem(
                ingredient_id=pred.ingredient_id,
                ingredient_name=pred.ingredient_name,
                base_unit=pred.base_unit,
                recommended_buy_qty=round(pred.recommended_buy_qty, 3),
                narrative=narrative,
                factors=factors,
            )
        )

    return XaiRecapResponse(
        executive_summary=executive_summary,
        budget_overview=BudgetOverview(
            total_items_to_buy=budget.total_items_to_buy,
            total_estimated_budget=round(budget.total_estimated_budget, 2),
            has_unpriced_items=budget.has_unpriced_items,
            note=budget_note,
        ),
        shopping_bullets=shopping_bullets,
        priority_actions=priority_actions[:5],
        explanations=explanations,
        guardrail_triggered=guardrail_triggered,
        guardrail_reason=guardrail_reason,
        referenced_ingredients=sorted(referenced),
        metadata=RecapMetadata(
            model_name=model_name,
            provider=provider,
            prompt_version=PROMPT_VERSION,
            latency_ms=latency_ms,
        ),
    )


def _default_explanation(
    target_date,
    pred: PredictionContextItem,
    low_item: LowStockIngredient | None,
    waste_item,
) -> tuple[str, list[ExplanationFactor]]:
    date_label = format_id_date(target_date)
    qty_str = format_qty(pred.recommended_buy_qty)
    usage_str = format_qty(pred.predicted_usage)
    trend_val = pred.trend_pct

    factors = [
        ExplanationFactor(
            factor_name="Tren pemakaian 7 hari",
            impact=format_pct(trend_val, signed=True),
            direction="increase" if trend_val > 0 else ("decrease" if trend_val < 0 else "neutral"),
            detail=f"Perkiraan pemakaian untuk {date_label} sebesar {usage_str} {pred.base_unit}.",
        )
    ]
    if low_item is not None:
        factors.append(
            ExplanationFactor(
                factor_name="Stok di bawah batas aman",
                impact=f"{format_qty(low_item.current_stock)} / {format_qty(low_item.min_stock_threshold)} {low_item.base_unit}",
                direction="increase",
                detail=f"Stok layak berada di bawah batas minimum {format_qty(low_item.min_stock_threshold)} {low_item.base_unit}.",
            )
        )
    if waste_item is not None:
        factors.append(
            ExplanationFactor(
                factor_name="Riwayat bahan rusak 7 hari",
                impact=f"-{format_qty(waste_item.wasted_qty)} {waste_item.base_unit}",
                direction="decrease",
                detail="Sesuaikan ukuran pembelian agar tidak terjadi penumpukan susut.",
            )
        )

    if pred.recommended_buy_qty > 0:
        if pred.price_available and pred.estimated_subtotal is not None:
            price_info = f" dengan estimasi subtotal {format_rp(pred.estimated_subtotal)}"
        else:
            price_info = " (Harga belum tersedia)"
        narrative = (
            f"Disarankan membeli {qty_str} {pred.base_unit} {pred.ingredient_name} untuk {date_label}"
            f"{price_info}; perkiraan pemakaian {usage_str} {pred.base_unit}."
        )
    else:
        narrative = (
            f"Stok {pred.ingredient_name} masih mencukupi untuk kebutuhan {date_label} "
            f"(perkiraan pemakaian {usage_str} {pred.base_unit}); belum perlu pembelian tambahan."
        )
    return narrative, factors


def build_deterministic_recap_response(
    req: XaiRecapRequest,
    *,
    budget: BudgetSummary,
    guardrail_triggered: bool,
    guardrail_reason: str | None,
    latency_ms: int = 0,
    model_name: str = "xai-recap-deterministic-v2",
    provider: str = "fastapi-local",
) -> XaiRecapResponse:
    ctx = req.context
    target_preds = _target_predictions(req)
    has_any = bool(
        ctx.low_stock_ingredients
        or ctx.expiring_batches
        or ctx.recent_waste_7d
        or target_preds
    )
    if not has_any:
        return XaiRecapResponse(
            executive_summary="Belum terdapat data stok atau prediksi aktif yang cukup untuk menyusun rekap daftar belanja.",
            budget_overview=BudgetOverview(
                total_items_to_buy=0,
                total_estimated_budget=0.0,
                has_unpriced_items=False,
                note="Belum ada bahan yang perlu dibeli atau data konteks masih kosong.",
            ),
            shopping_bullets=[],
            priority_actions=[],
            explanations=[],
            guardrail_triggered=True,
            guardrail_reason="insufficient_context",
            referenced_ingredients=[],
            metadata=RecapMetadata(
                model_name=model_name,
                provider=provider,
                prompt_version=PROMPT_VERSION,
                latency_ms=latency_ms,
            ),
        )

    actions: list[PriorityAction] = []
    for batch in ctx.expiring_batches:
        if len(actions) >= 5:
            break
        is_exp = batch.expiry_status.upper() == "EXPIRED"
        actions.append(
            PriorityAction(
                priority="high",
                title=(
                    f"Sisihkan batch kedaluwarsa {batch.ingredient_name}"
                    if is_exp
                    else f"Prioritaskan pemakaian {batch.ingredient_name} (FIFO)"
                ),
                detail=(
                    f"Sisa {format_qty(batch.remaining_qty)} {batch.base_unit} sudah melewati batas simpan."
                    if is_exp
                    else f"Sisa {format_qty(batch.remaining_qty)} {batch.base_unit} mendekati batas simpan ({batch.remaining_days} hari lagi)."
                ),
                ingredient_id=batch.ingredient_id,
            )
        )
    for item in ctx.low_stock_ingredients:
        if len(actions) >= 5:
            break
        actions.append(
            PriorityAction(
                priority="high",
                title=f"Restok {item.name} di bawah batas aman",
                detail=f"Stok layak {format_qty(item.current_stock)} {item.base_unit} di bawah batas minimum {format_qty(item.min_stock_threshold)} {item.base_unit}.",
                ingredient_id=item.ingredient_id,
            )
        )
    for waste in ctx.recent_waste_7d:
        if len(actions) >= 5:
            break
        actions.append(
            PriorityAction(
                priority="medium",
                title=f"Evaluasi susut {waste.ingredient_name}",
                detail=f"Tercatat {format_qty(waste.wasted_qty)} {waste.base_unit} rusak dalam 7 hari terakhir.",
                ingredient_id=waste.ingredient_id,
            )
        )

    date_label = format_id_date(req.target_date)
    if budget.total_items_to_buy > 0:
        if budget.has_unpriced_items:
            budget_note = (
                f"Estimasi anggaran parsial sebesar {format_rp(budget.total_estimated_budget)} untuk "
                f"{budget.priced_items_count} bahan berharga; {budget.unpriced_items_count} bahan belum memiliki harga acuan."
            )
            summary = (
                f"Disarankan membeli {budget.total_items_to_buy} bahan untuk {date_label} dengan "
                f"estimasi anggaran parsial {format_rp(budget.total_estimated_budget)} (sebagian harga belum tersedia)."
            )
        else:
            budget_note = "Estimasi anggaran dihitung dari harga satuan acuan bahan baku."
            summary = (
                f"Disarankan membeli {budget.total_items_to_buy} bahan untuk {date_label} "
                f"dengan total estimasi anggaran {format_rp(budget.total_estimated_budget)}."
            )
    else:
        budget_note = "Tidak ada bahan yang perlu dibeli untuk tanggal target."
        summary = f"Stok bahan baku yang dipantau masih mencukupi untuk kebutuhan {date_label}."

    return _build_pinned_response(
        req,
        budget=budget,
        executive_summary=summary,
        budget_note=budget_note,
        bullet_text_by_id={},
        priority_actions=actions,
        explanation_by_id={},
        guardrail_triggered=guardrail_triggered,
        guardrail_reason=guardrail_reason,
        latency_ms=latency_ms,
        model_name=model_name,
        provider=provider,
    )


def analyze_recap(
    req: XaiRecapRequest,
    settings: Settings,
    *,
    llm_caller: Callable[..., LLMResult] | None = None,
    repair_caller: Callable[..., LLMResult] | None = None,
) -> XaiRecapResponse:
    started = time.perf_counter()
    target_preds = _target_predictions(req)
    budget = _resolve_budget_summary(req, target_preds)

    _, allowed_names = _allowed_entities(req)
    if find_prompt_injection(" ".join(sorted(allowed_names))):
        return build_deterministic_recap_response(
            req,
            budget=budget,
            guardrail_triggered=True,
            guardrail_reason="out_of_domain",
            latency_ms=max(0, round((time.perf_counter() - started) * 1000)),
        )

    ctx = req.context
    has_any = bool(
        ctx.low_stock_ingredients
        or ctx.expiring_batches
        or ctx.recent_waste_7d
        or target_preds
    )
    if not has_any:
        return build_deterministic_recap_response(
            req,
            budget=budget,
            guardrail_triggered=True,
            guardrail_reason="insufficient_context",
            latency_ms=max(0, round((time.perf_counter() - started) * 1000)),
        )

    caller = llm_caller or call_split_llm
    repair_fn = repair_caller or call_repair_once
    user_prompt = build_user_prompt(req)

    llm_res = caller(
        role="narrative",
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        json_schema=STRICT_RECAP_JSON_SCHEMA,
        settings=settings,
        max_tokens=1400,
    )

    if not llm_res.ok:
        return build_deterministic_recap_response(
            req,
            budget=budget,
            guardrail_triggered=False,
            guardrail_reason=None,
            latency_ms=max(0, round((time.perf_counter() - started) * 1000)),
        )

    ok, parsed, failures, reason = verify_recap_output(llm_res.raw_text, req, budget)
    model_name = llm_res.model_name
    provider = llm_res.provider

    elapsed_s = time.perf_counter() - started
    remaining_s = settings.llm_total_budget_s - elapsed_s
    should_repair = llm_caller is None or repair_caller is not None
    if not ok and remaining_s >= 5.0 and should_repair:
        repaired = repair_fn(
            model_name=llm_res.model_name,
            system_prompt=SYSTEM_PROMPT,
            user_prompt=user_prompt,
            bad_output=llm_res.raw_text,
            violations=failures,
            json_schema=STRICT_RECAP_JSON_SCHEMA,
            settings=settings,
            timeout_s=min(6.0, remaining_s - 0.5),
            max_tokens=1400,
        )
        if repaired.ok:
            ok, parsed, failures, reason = verify_recap_output(repaired.raw_text, req, budget)
            model_name = repaired.model_name
            provider = repaired.provider

    total_ms = max(0, round((time.perf_counter() - started) * 1000))
    if not ok or parsed is None:
        return build_deterministic_recap_response(
            req,
            budget=budget,
            guardrail_triggered=True,
            guardrail_reason=reason or "ungrounded_claim",
            latency_ms=total_ms,
        )

    return _build_pinned_response(
        req,
        budget=budget,
        executive_summary=parsed.executive_summary,
        budget_note=parsed.budget_note,
        bullet_text_by_id={b.ingredient_id: b.bullet_text for b in parsed.bullet_narratives},
        priority_actions=parsed.priority_actions,
        explanation_by_id={e.ingredient_id: (e.narrative, e.factors) for e in parsed.explanations},
        guardrail_triggered=False,
        guardrail_reason=None,
        latency_ms=total_ms,
        model_name=model_name,
        provider=provider,
    )
