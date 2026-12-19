import base64
import binascii
from datetime import date, datetime
from difflib import SequenceMatcher
import io
import ipaddress
import re
import time
from typing import Any, Callable
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import httpx
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AppError
from app.guardrails.text_grounding import INJECTION_PATTERNS, find_prompt_injection
from app.llm.client import LLMResult, call_split_llm, call_vision_llm
from app.prompts.ocr import (
    MATCHER_SYSTEM_PROMPT,
    OCR_MODEL_VERSION,
    OCR_PROMPT_VERSION,
    VISION_SYSTEM_PROMPT,
    VISION_USER_PROMPT,
    build_matcher_user_prompt,
)
from app.schemas.ocr import (
    STRICT_OCR_MATCH_JSON_SCHEMA,
    STRICT_VISION_OCR_JSON_SCHEMA,
    KnownIngredient,
    OcrItemOutput,
    OcrMatchBatchOutput,
    OcrMetadata,
    OcrRequest,
    OcrResponse,
    VisionExtractionOutput,
)


MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_GROQ_BASE64_CHARS = 3_400_000
MAX_IMAGE_DIMENSION = 2048

UNIT_ALIASES: dict[str, str] = {
    "g": "g",
    "gr": "g",
    "gram": "g",
    "grm": "g",
    "kg": "kg",
    "kgs": "kg",
    "kilogram": "kg",
    "kilo": "kg",
    "l": "l",
    "lt": "l",
    "ltr": "l",
    "liter": "l",
    "ml": "ml",
    "mililiter": "ml",
    "cc": "ml",
    "pack": "pack",
    "pak": "pack",
    "pck": "pack",
    "bks": "pack",
    "bungkus": "pack",
    "pouch": "pack",
    "pcs": "pcs",
    "pc": "pcs",
    "piece": "pcs",
    "pieces": "pcs",
    "bh": "pcs",
    "buah": "pcs",
    "btl": "pcs",
    "botol": "pcs",
    "butir": "pcs",
    "biji": "pcs",
}

CONTAINER_UNITS = frozenset({"pcs", "pack", "dus", "bal", "box", "ikat", "ekor", "kaleng"})
MATCHING_NOISE_WORDS = CONTAINER_UNITS | frozenset({"botol", "btl", "bks", "bungkus", "pak", "pouch", "klg", "buah", "butir"})
METRIC_UNITS = frozenset({"g", "kg", "ml", "l"})

NON_INGREDIENT_RE = re.compile(
    r"\b(?:"
    r"plastik|kantong|kresek|tas\s+belanja|goodie\s+bag|"
    r"ongkir|ongkos\s+kirim|biaya\s+kirim|delivery|kurir|parkir|"
    r"biaya\s+admin|biaya\s+layanan|service\s+charge|"
    r"ppn|pajak|tax|diskon|discount|potongan|voucher|promo|"
    r"pembulatan|rounding|subtotal|sub\s+total|grand\s+total|"
    r"total\s+belanja|total\s+bayar|tunai|cash|kembalian|kembali|qris|debit"
    r")\b",
    flags=re.IGNORECASE,
)

EMBEDDED_MEASURE_RE = re.compile(
    r"\b(\d+(?:[.,]\d+)?)\s*(kg|kilo|kilogram|gram|gr|grm|g|liter|ltr|lt|l|ml|mililiter)\b",
    flags=re.IGNORECASE,
)

ABBREVIATION_MAP: dict[str, str] = {
    "aym": "ayam",
    "flt": "fillet",
    "filet": "fillet",
    "kntg": "kentang",
    "kps": "kupas",
    "bcs": "buncis",
    "wrt": "wortel",
    "tmt": "tomat",
    "bwg": "bawang",
    "pth": "putih",
    "bmb": "bombay",
    "myk": "minyak",
    "grg": "goreng",
    "mrg": "margarin",
    "tp": "tepung",
    "tpg": "tepung",
    "trg": "terigu",
    "gl": "gula",
    "psr": "pasir",
    "mrh": "merah",
    "tlr": "telur",
    "telor": "telur",
    "kju": "keju",
    "ss": "saus",
    "myo": "mayones",
    "sld": "selada",
    "tmn": "timun",
    "skm": "susu kental manis",
    "bbk": "bubuk",
    "mnrl": "mineral",
    "btl": "botol",
}


def _detect_magic_mime(raw_bytes: bytes) -> str | None:
    if len(raw_bytes) < 12:
        return None
    if raw_bytes[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if raw_bytes[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
        return "image/webp"
    return None


def _is_safe_https_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        return False
    host = parsed.hostname.lower()
    if host in {"localhost", "127.0.0.1", "::1"} or host.endswith(".local"):
        return False
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            return False
    except ValueError:
        pass
    return True


def _load_image_bytes(req: OcrRequest) -> bytes:
    if req.image_base64:
        raw_b64 = req.image_base64.strip()
        if raw_b64.startswith("data:") and "," in raw_b64:
            raw_b64 = raw_b64.split(",", 1)[1].strip()
        try:
            raw_bytes = base64.b64decode(raw_b64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise AppError(400, "INVALID_INPUT", "Data image_base64 tidak valid.") from exc
    elif req.image_url:
        url = req.image_url.strip()
        if not _is_safe_https_url(url):
            raise AppError(400, "INVALID_INPUT", "URL gambar harus memakai HTTPS publik yang valid.")
        try:
            resp = httpx.get(url, timeout=5.0, follow_redirects=False)
            resp.raise_for_status()
            raw_bytes = resp.content
        except Exception as exc:
            raise AppError(400, "INVALID_INPUT", "Gagal mengunduh gambar struk dari image_url.") from exc
    else:
        raise AppError(400, "INVALID_INPUT", "Sumber gambar struk tidak tersedia.")

    if not raw_bytes or len(raw_bytes) > MAX_IMAGE_BYTES:
        raise AppError(400, "INVALID_INPUT", "Ukuran foto struk harus antara 1 byte hingga 5 MB.")
    return raw_bytes


def prepare_receipt_image(req: OcrRequest) -> tuple[str, str]:
    """Validate receipt image bytes and downscale oversized photos for Groq Vision."""
    raw_bytes = _load_image_bytes(req)
    detected_mime = _detect_magic_mime(raw_bytes)
    if not detected_mime or detected_mime != req.mime_type:
        raise AppError(
            400,
            "INVALID_INPUT",
            "Isi berkas tidak cocok dengan format foto JPG, PNG, atau WebP yang valid.",
        )

    try:
        with Image.open(io.BytesIO(raw_bytes)) as probe:
            probe.verify()
        with Image.open(io.BytesIO(raw_bytes)) as opened:
            orientation = opened.getexif().get(274, 1)
            img = ImageOps.exif_transpose(opened)
            img.load()
            width, height = img.size
            original_b64 = base64.b64encode(raw_bytes).decode("ascii")
            if (
                orientation == 1
                and max(width, height) <= MAX_IMAGE_DIMENSION
                and len(original_b64) <= MAX_GROQ_BASE64_CHARS
            ):
                return detected_mime, original_b64

            if img.mode in ("RGBA", "LA", "P"):
                canvas = Image.new("RGB", img.size, (255, 255, 255))
                if img.mode == "P":
                    img = img.convert("RGBA")
                alpha = img.split()[-1] if img.mode in ("RGBA", "LA") else None
                canvas.paste(img, mask=alpha)
                rgb_img = canvas
            elif img.mode != "RGB":
                rgb_img = img.convert("RGB")
            else:
                rgb_img = img

            for max_dim in (2048, 1600, 1280):
                candidate = rgb_img.copy()
                candidate.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
                for quality in (88, 78, 70):
                    buf = io.BytesIO()
                    candidate.save(buf, format="JPEG", quality=quality, optimize=True)
                    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
                    if len(encoded) <= MAX_GROQ_BASE64_CHARS:
                        return "image/jpeg", encoded

            return "image/jpeg", encoded
    except AppError:
        raise
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise AppError(400, "INVALID_INPUT", "Berkas foto struk rusak atau tidak dapat dibaca.") from exc


def normalize_unit(raw_unit: str | None) -> str:
    cleaned = re.sub(r"[^a-z0-9]", "", (raw_unit or "").strip().lower())
    if not cleaned:
        return "pcs"
    return UNIT_ALIASES.get(cleaned, cleaned[:30])


def _is_unit_compatible(unit_a: str, unit_b: str) -> bool:
    a = normalize_unit(unit_a)
    b = normalize_unit(unit_b)
    if a == b:
        return True
    pair = {a, b}
    return pair == {"g", "kg"} or pair == {"ml", "l"}


def _is_non_ingredient_line(raw_name: str, flagged_non_ingredient: bool) -> bool:
    if flagged_non_ingredient:
        return True
    return bool(NON_INGREDIENT_RE.search(raw_name or ""))


def _sanitize_raw_name(raw_name: str) -> tuple[str, bool]:
    cleaned = " ".join((raw_name or "").strip().split())
    if find_prompt_injection(cleaned):
        sanitized = cleaned
        for pat in INJECTION_PATTERNS:
            sanitized = re.sub(re.escape(pat), "", sanitized, flags=re.IGNORECASE)
        sanitized = " ".join(sanitized.split())
        return (sanitized[:120] or "Item Struk"), True
    return (cleaned[:200] or "Item Struk"), False


def _normalize_for_matching(text: str, *, strip_measures: bool = True) -> str:
    lowered = (text or "").lower()
    if strip_measures:
        lowered = EMBEDDED_MEASURE_RE.sub(" ", lowered)
    lowered = re.sub(r"[^a-z0-9\s]", " ", lowered)
    tokens: list[str] = []
    for tok in lowered.split():
        if tok.isdigit() and strip_measures:
            continue
        expanded = ABBREVIATION_MAP.get(tok, tok)
        for sub in expanded.split():
            if strip_measures and sub in MATCHING_NOISE_WORDS:
                continue
            tokens.append(sub)
    return " ".join(tokens)


def _match_deterministic(
    raw_name: str,
    known_ingredients: list[KnownIngredient],
) -> tuple[KnownIngredient | None, float]:
    if not known_ingredients:
        return None, 0.0

    item_norm = _normalize_for_matching(raw_name)
    if not item_norm:
        return None, 0.0
    item_tokens = set(item_norm.split())

    scored: list[tuple[float, KnownIngredient]] = []
    for ing in known_ingredients:
        ing_norm = _normalize_for_matching(ing.name, strip_measures=True)
        if not ing_norm:
            continue
        if item_norm == ing_norm:
            return ing, 0.98

        ing_tokens = set(ing_norm.split())
        seq_ratio = SequenceMatcher(None, item_norm, ing_norm).ratio()
        dice_overlap = (2.0 * len(item_tokens & ing_tokens)) / max(len(item_tokens) + len(ing_tokens), 1)
        contains_bonus = 0.86 if ing_tokens and ing_tokens <= item_tokens else 0.0
        score = max(seq_ratio, 0.65 * dice_overlap + 0.35 * seq_ratio, contains_bonus)
        scored.append((score, ing))

    if not scored:
        return None, 0.0
    scored.sort(key=lambda pair: pair[0], reverse=True)
    best_score, best_ing = scored[0]
    second_score = scored[1][0] if len(scored) > 1 else 0.0

    if best_score >= 0.85 and (best_score - second_score >= 0.08 or best_score >= 0.95):
        return best_ing, min(0.96, round(best_score, 2))
    return None, 0.0


def _extract_embedded_measure(raw_name: str) -> tuple[float, str] | None:
    match = EMBEDDED_MEASURE_RE.search(raw_name or "")
    if not match:
        return None
    raw_num = match.group(1).replace(",", ".")
    try:
        amount = float(raw_num)
    except ValueError:
        return None
    if amount <= 0:
        return None
    return amount, normalize_unit(match.group(2))


def _reconcile_amounts(
    qty: float,
    unit_price: float | None,
    subtotal: float | None,
) -> tuple[float, float]:
    if subtotal is not None and subtotal >= 0:
        clean_sub = round(float(subtotal), 2)
        if unit_price is not None and unit_price >= 0:
            expected = round(qty * float(unit_price), 2)
            if abs(expected - clean_sub) <= max(1.0, 0.01 * clean_sub):
                return round(float(unit_price), 2), clean_sub
        return round(clean_sub / qty, 2), clean_sub

    if unit_price is not None and unit_price >= 0:
        clean_price = round(float(unit_price), 2)
        return clean_price, round(qty * clean_price, 2)

    return 0.0, 0.0


def _parse_valid_receipt_date(raw_date: str | None, today_wita: date) -> str | None:
    if not raw_date:
        return None
    candidate = raw_date.strip()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", candidate):
        return None
    try:
        parsed = date.fromisoformat(candidate)
    except ValueError:
        return None
    if parsed > today_wita:
        return None
    return candidate


def _raise_upstream_error(llm_res: LLMResult) -> None:
    if llm_res.error_code == "UPSTREAM_RATE_LIMIT":
        raise AppError(
            429,
            "UPSTREAM_RATE_LIMIT",
            "Layanan OCR sedang sibuk atau melewati batas kuota, coba lagi sebentar.",
        )
    raise AppError(
        503,
        "MODEL_UNAVAILABLE",
        "Layanan baca struk sedang tidak tersedia.",
    )


def process_receipt_ocr(
    req: OcrRequest,
    settings: Settings,
    *,
    vision_caller: Callable[..., LLMResult] | None = None,
    matcher_caller: Callable[..., LLMResult] | None = None,
    today_wita: date | None = None,
) -> OcrResponse:
    """Two-step receipt OCR: Qwen Vision extraction followed by ingredient matching."""
    started = time.perf_counter()
    current_wita = today_wita or datetime.now(ZoneInfo(settings.business_timezone)).date()
    mime_type, clean_b64 = prepare_receipt_image(req)

    v_caller = vision_caller or call_vision_llm
    m_caller = matcher_caller or call_split_llm

    vision_res = v_caller(
        system_prompt=VISION_SYSTEM_PROMPT,
        user_prompt=VISION_USER_PROMPT,
        mime_type=mime_type,
        image_base64=clean_b64,
        json_schema=STRICT_VISION_OCR_JSON_SCHEMA,
        settings=settings,
    )
    if not vision_res.ok:
        _raise_upstream_error(vision_res)

    try:
        extracted = VisionExtractionOutput.model_validate_json(vision_res.raw_text)
    except (ValidationError, ValueError) as exc:
        raise AppError(422, "OCR_UNREADABLE", "Foto struk buram atau tidak terbaca.") from exc

    if not extracted.is_receipt or not extracted.readable:
        raise AppError(422, "OCR_UNREADABLE", "Foto struk buram atau tidak terbaca.")

    # Step 2A: Filter non-ingredients and run fast deterministic matching first.
    known_by_id = {str(ing.id): ing for ing in req.known_ingredients}
    working_items: list[dict[str, Any]] = []
    ambiguous_payload: list[dict[str, Any]] = []
    ambiguous_indices: set[int] = set()

    for item in extracted.items:
        raw_name, had_injection = _sanitize_raw_name(item.raw_name)
        if item.qty <= 0 or _is_non_ingredient_line(raw_name, item.is_non_ingredient):
            continue

        unit = normalize_unit(item.unit)
        matched_ing, det_conf = _match_deterministic(raw_name, req.known_ingredients)
        idx = len(working_items)
        entry = {
            "raw_name": raw_name,
            "orig_qty": float(item.qty),
            "qty": float(item.qty),
            "unit": unit,
            "unit_price": item.unit_price,
            "subtotal": item.subtotal,
            "vision_confidence": float(item.confidence),
            "matched_ing": matched_ing,
            "match_confidence": min(float(item.confidence), det_conf) if matched_ing else float(item.confidence),
            "converted_by_matcher": False,
        }
        working_items.append(entry)

        if matched_ing is None and req.known_ingredients and not had_injection:
            ambiguous_indices.add(idx)
            ambiguous_payload.append(
                {
                    "index": idx,
                    "raw_name": raw_name,
                    "qty": entry["qty"],
                    "unit": unit,
                }
            )

    if not working_items:
        raise AppError(422, "OCR_UNREADABLE", "Foto struk buram atau tidak terbaca.")

    # Step 2B: Text LLM disambiguation only for unmatched items if budget remains.
    elapsed_s = time.perf_counter() - started
    remaining_s = settings.ocr_total_budget_s - elapsed_s
    should_call_matcher = bool(ambiguous_payload and remaining_s >= 3.0)
    if should_call_matcher:
        matcher_res = m_caller(
            role="ocr_matcher",
            system_prompt=MATCHER_SYSTEM_PROMPT,
            user_prompt=build_matcher_user_prompt(ambiguous_payload, req.known_ingredients),
            json_schema=STRICT_OCR_MATCH_JSON_SCHEMA,
            settings=settings,
            max_tokens=900,
            primary_timeout_s=min(6.0, remaining_s - 0.5),
            failover_timeout_s=min(5.0, max(2.0, remaining_s - 1.5)),
            total_budget_s=max(2.0, remaining_s),
        )
        if matcher_res.ok:
            try:
                match_out = OcrMatchBatchOutput.model_validate_json(matcher_res.raw_text)
                for decision in match_out.matches:
                    if decision.index not in ambiguous_indices:
                        continue
                    target = working_items[decision.index]
                    if target["matched_ing"] is not None:
                        continue
                    cand_id = (decision.matched_ingredient_id or "").strip()
                    matched_ing = known_by_id.get(cand_id)
                    if matched_ing is not None:
                        target["matched_ing"] = matched_ing
                        target["match_confidence"] = min(
                            target["vision_confidence"],
                            max(0.0, min(0.95, float(decision.confidence))),
                        )
                        if decision.normalized_qty and decision.normalized_unit:
                            cand_unit = normalize_unit(decision.normalized_unit)
                            if _is_unit_compatible(cand_unit, matched_ing.base_unit):
                                target["qty"] = float(decision.normalized_qty)
                                target["unit"] = cand_unit
                                target["converted_by_matcher"] = True
                    else:
                        target["match_confidence"] = min(target["vision_confidence"], 0.5)
            except (ValidationError, ValueError):
                pass

    # Final normalization, embedded measure conversion, and arithmetic verification.
    final_items: list[OcrItemOutput] = []
    needs_manual_review = False

    for entry in working_items:
        matched_ing: KnownIngredient | None = entry["matched_ing"]
        orig_qty = max(0.001, float(entry["orig_qty"]))
        unit_price, subtotal = _reconcile_amounts(orig_qty, entry["unit_price"], entry["subtotal"])
        qty = max(0.001, float(entry["qty"]))
        unit = entry["unit"]

        if (
            matched_ing
            and not entry["converted_by_matcher"]
            and unit in CONTAINER_UNITS
            and normalize_unit(matched_ing.base_unit) in METRIC_UNITS
        ):
            embedded = _extract_embedded_measure(entry["raw_name"])
            if embedded and _is_unit_compatible(embedded[1], matched_ing.base_unit):
                qty = round(orig_qty * embedded[0], 3)
                unit = embedded[1]

        qty = round(max(0.001, qty), 3)
        if subtotal > 0 and qty != orig_qty:
            unit_price = round(subtotal / qty, 2)
        confidence = round(max(0.0, min(1.0, float(entry["match_confidence"]))), 2)

        if matched_ing is None or confidence < 0.75 or subtotal <= 0:
            needs_manual_review = True
        elif not _is_unit_compatible(unit, matched_ing.base_unit):
            needs_manual_review = True

        final_items.append(
            OcrItemOutput(
                raw_name=entry["raw_name"],
                matched_ingredient_id=matched_ing.id if matched_ing else None,
                matched_name=matched_ing.name if matched_ing else None,
                qty=qty,
                unit=unit,
                unit_price=unit_price,
                subtotal=subtotal,
                confidence=confidence,
            )
        )

    total_amount = round(sum(item.subtotal for item in final_items), 2)
    if extracted.printed_total is not None and extracted.printed_total > 0:
        diff = abs(extracted.printed_total - total_amount)
        if diff > max(1000.0, 0.05 * extracted.printed_total):
            needs_manual_review = True

    total_ms = max(0, round((time.perf_counter() - started) * 1000))
    return OcrResponse(
        receipt_id=req.receipt_id,
        receipt_date=_parse_valid_receipt_date(extracted.receipt_date, current_wita),
        items=final_items,
        total_amount=total_amount,
        needs_manual_review=needs_manual_review,
        metadata=OcrMetadata(
            model_name=vision_res.model_name,
            provider=vision_res.provider,
            prompt_version=OCR_PROMPT_VERSION,
            model_version=OCR_MODEL_VERSION,
            latency_ms=total_ms,
        ),
    )
