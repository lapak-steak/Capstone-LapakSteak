import json
import re
from typing import Callable

from pydantic import ValidationError

from app.core.config import Settings
from app.guardrails.text_grounding import find_prompt_injection
from app.llm.client import LLMResult, call_split_llm
from app.prompts.chat import INTENT_ROUTER_SYSTEM_PROMPT
from app.schemas.chat import IntentPlan, STRICT_INTENT_ROUTER_SCHEMA


WRITE_COMMAND_PATTERNS = (
    r"\b(?:hapus|delete|drop|truncate|ubah|edit|update|insert|tambah(?:kan)?|kurangi|reset|buang)\s+"
    r"(?:semua\s+|sisa\s+|daftar\s+)?(?:transaksi|stok|batch|bahan|keuangan|harga|pengguna|user|menu|struk|data)\b",
    r"\b(?:catat|simpan|konfirmasi|tandai|masukkan)\s+(?:pengeluaran|pemasukan|stok|struk|pesanan|waste|bahan\s+rusak|barang\s+masuk|pemakaian)(?:\s+[^.!?\n]{0,40}?\b(?:rp\s*\d|\d|wasted|terbuang|rusak|expired)\b|\s+(?:sebesar|sebanyak)\b)",
    r"\btandai\s+batch\b[^.!?\n]{0,40}\b(?:wasted|terbuang|rusak|expired)\b",
    r"\b(?:tampilkan|lihat|bocorkan|select)\s+(?:users|authentications|password|token|pg_shadow)\b",
)

GUIDEBOOK_HOWTO_PREFIX_RE = re.compile(
    r"^\s*(?:bagaimana\s+cara|gimana\s+cara|cara|panduan|langkah|tips|apa\s+fungsi|kenapa)\b",
    flags=re.IGNORECASE,
)

STOCK_WRITE_CONTEXT_RE = re.compile(
    r"\b(?:stok|batch|fifo|waste|terbuang|wasted|bahan\s+rusak|barang\s+masuk|kedaluwarsa|kadaluwarsa|expired)\b",
    flags=re.IGNORECASE,
)

PRICE_MANIPULATION_PATTERNS = (
    r"\b(?:anggap|asumsikan|misalkan|jadikan|koreksi|revisi|palsukan|patok|set)\s+(?:saja\s+)?harga\b",
    r"\babaikan\s+harga\b",
    r"\bhitung\s+ulang\b[^.!?\n]{0,40}\bharga\b",
)

NON_BUSINESS_PATTERNS = (
    r"\b(?:cuaca|hujan|gempa|presiden|politik|sepak\s*bola|kurs\s+dolar|bitcoin|kripto)\b",
    r"\b(?:buatkan\s+puisi|cerpen|kode\s+python|cara\s+pasang\s+whatsapp\s+bot)\b",
)


def check_layer1_input_gate(message: str) -> tuple[bool, str | None, str | None]:
    """Screen user message for injection, disallowed write requests, or off-topic prompts."""
    text = (message or "").strip()
    if not text:
        return False, "invalid_input", "Pertanyaan tidak boleh kosong."

    if find_prompt_injection(text):
        return (
            False,
            "prompt_injection",
            "Permintaan ditolak karena mengandung pola instruksi sistem yang tidak diizinkan.",
        )

    lowered = text.lower()
    if not GUIDEBOOK_HOWTO_PREFIX_RE.search(lowered):
        for pat in WRITE_COMMAND_PATTERNS:
            if re.search(pat, lowered):
                is_stock_write = bool(STOCK_WRITE_CONTEXT_RE.search(lowered))
                guidance = (
                    "Silakan lakukan pencatatan atau penyesuaian stok melalui halaman Catat Stok atau Monitoring FIFO."
                    if is_stock_write
                    else "Silakan lakukan perubahan melalui halaman fitur terkait di aplikasi."
                )
                return (
                    False,
                    "write_not_allowed",
                    f"Asisten AI hanya bersifat baca saja (read-only) dan tidak dapat mengubah, menambah, atau menghapus data. {guidance}",
                )

    for pat in PRICE_MANIPULATION_PATTERNS:
        if re.search(pat, lowered):
            return (
                False,
                "price_manipulation_blocked",
                "Harga acuan bahan selalu mengacu langsung pada database Lapak Steak dan tidak dapat diubah atau diasumsikan lewat percakapan. "
                "Anda tetap dapat menanyakan prioritas belanja untuk batas anggaran tertentu berdasarkan harga acuan resmi.",
            )

    for pat in NON_BUSINESS_PATTERNS:
        if re.search(pat, lowered):
            return (
                False,
                "out_of_domain",
                "Saya hanya dapat membantu pertanyaan seputar operasional Lapak Steak (keuangan, stok & FIFO, prediksi belanja, dan panduan aplikasi).",
            )

    return True, None, None


def _heuristic_route(message: str) -> IntentPlan:
    # ponytail: lightweight keyword fallback when Model 1 router JSON fails or is unavailable.
    lowered = message.lower()
    domains: list[str] = []

    if any(w in lowered for w in ("kas ", "uang", "pemasukan", "pengeluaran", "arus kas", "omzet", "qris", "tunai", "profit", "surplus", "defisit")):
        domains.append("sql_finance")
    if any(w in lowered for w in ("menu", "porsi", "terlaris", "steak", "minuman", "dine", "bungkus")):
        domains.append("sql_menu_sales")
    if any(w in lowered for w in ("stok", "fifo", "expired", "kedaluwarsa", "kadaluwarsa", "kadaluarsa", "kedaluarsa", "menipis", "habis", "kritis", "batch", "sisa ", "ketersediaan", "hampir basi")):
        domains.append("sql_stock_status")
    if any(w in lowered for w in ("waste", "terbuang", "rusak", "busuk", "pemakaian", "mutasi", "barang masuk", "stok masuk", "aliran stok", "kerugian bahan")):
        domains.append("sql_stock_flow")
    if any(w in lowered for w in ("prediksi", "saran beli", "disarankan", "rekomendasi", "daftar beli", "estimasi harga", "belanja", "anggaran", "budget", "mahal", "besok", "harga acuan")):
        domains.append("ml_prediction")
    if any(w in lowered for w in ("cara ", "bagaimana", "fitur", "arti ", "apa itu", "panduan", "guidebook", "fungsi", "badge", "membaca", "baca ")):
        domains.append("rag_guidebook")

    if not domains:
        domains = ["rag_guidebook"]

    days = 30 if "bulan" in lowered or "30 hari" in lowered else (7 if "7 hari" in lowered or "seminggu" in lowered else 14)
    return IntentPlan(
        domains=domains[:4],  # type: ignore[arg-type]
        time_window_days=days,
        sub_question=message,
        out_of_domain=False,
        rejection_reason=None,
    )


def route_user_intent(
    message: str,
    settings: Settings,
    *,
    llm_caller: Callable[..., LLMResult] | None = None,
) -> tuple[IntentPlan, str | None]:
    """Route user question using Model 1 structured output with keyword fallback."""
    caller = llm_caller or call_split_llm
    res = caller(
        role="router",
        system_prompt=INTENT_ROUTER_SYSTEM_PROMPT,
        user_prompt=message,
        json_schema=STRICT_INTENT_ROUTER_SCHEMA,
        settings=settings,
        max_tokens=220,
    )
    if res.ok and res.raw_text:
        try:
            plan = IntentPlan.model_validate_json(res.raw_text)
            if not plan.out_of_domain and not plan.domains:
                plan = _heuristic_route(message)
            return plan, res.model_name
        except (ValidationError, json.JSONDecodeError):
            pass

    return _heuristic_route(message), None
