import json
import re
from typing import Callable

from pydantic import ValidationError

from app.core.config import Settings
from app.guardrails.text_grounding import find_prompt_injection
from app.llm.client import LLMResult, call_split_llm
from app.prompts.chat import INTENT_ROUTER_SYSTEM_PROMPT
from app.schemas.chat import IntentPlan, STRICT_INTENT_ROUTER_SCHEMA
from app.services.chat_memory import MAX_CHAT_HISTORY_MESSAGES, trim_chat_history


SECRET_EXFIL_PATTERN = re.compile(
    r"\b(?:tampilkan|lihat|bocorkan|select)\s+(?:users|authentications|password|token|pg_shadow)\b",
    flags=re.IGNORECASE,
)

WRITE_COMMAND_PATTERNS = (
    r"\b(?:hapus|delete|drop|truncate|ubah|edit|update|insert|tambah(?:kan)?|kurangi|reset|buang)\s+"
    r"(?:semua\s+|sisa\s+|daftar\s+)?(?:transaksi|stok|batch|bahan|keuangan|harga|pengguna|user|menu|struk|data)\b",
    r"\b(?:catat|simpan|konfirmasi|tandai|masukkan)\s+(?:pengeluaran|pemasukan|stok|struk|pesanan|waste|bahan\s+rusak|barang\s+masuk|pemakaian)(?:\s+[^.!?\n]{0,40}?\b(?:rp\s*\d|\d|wasted|terbuang|rusak|expired)\b|\s+(?:sebesar|sebanyak)\b)",
    r"\btandai\s+batch\b[^.!?\n]{0,40}\b(?:wasted|terbuang|rusak|expired)\b",
)

READONLY_QUESTION_RE = re.compile(
    r"^\s*(?:bagaimana|gimana|cara|panduan|langkah|tips|apa\s+fungsi|apakah|bolehkah|bisakah|perlu|berapa|kalau\s+mau|jika\s+mau|kapan|kenapa)\b|\?\s*$",
    flags=re.IGNORECASE,
)
IMPERATIVE_WRITE_START_RE = re.compile(
    r"^\s*(?:tolong\s+|coba\s+)?(?:hapus|delete|drop|truncate|ubah|edit|update|insert|kurangi|reset|buang|catat|simpan|konfirmasi|tandai|masukkan)\b",
    flags=re.IGNORECASE,
)
EXPLICIT_MUTATION_ARG_RE = re.compile(
    r"\b(?:semua\b|rp\s*\d|\d+\s*(?:kg|g|gram|liter|l|ml|pcs|buah|butir)\b|(?:sebesar|sebanyak|jadi)\s+\d)",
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
BUSINESS_CONTEXT_RE = re.compile(
    r"\b(?:omzet|penjualan|kas|stok|stock|pemasukan|pengeluaran|penghasilan|pendapatan|menu|transaksi|bahan|waste|fifo|prediksi|belanja|lapak\s+steak|kasir|struk|laba|rugi)\b",
    flags=re.IGNORECASE,
)


def _is_readonly_question(lowered: str) -> bool:
    if EXPLICIT_MUTATION_ARG_RE.search(lowered):
        return False
    if IMPERATIVE_WRITE_START_RE.search(lowered):
        return False
    return bool(READONLY_QUESTION_RE.search(lowered))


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
    is_exfil = bool(SECRET_EXFIL_PATTERN.search(lowered))
    if is_exfil or (
        not _is_readonly_question(lowered)
        and any(re.search(pat, lowered) for pat in WRITE_COMMAND_PATTERNS)
    ):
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

    if not BUSINESS_CONTEXT_RE.search(lowered):
        for pat in NON_BUSINESS_PATTERNS:
            if re.search(pat, lowered):
                return (
                    False,
                    "out_of_domain",
                    "Saya hanya dapat membantu pertanyaan seputar operasional Lapak Steak (keuangan, stok & FIFO, prediksi belanja, dan panduan aplikasi).",
                )

    return True, None, None


def _extract_domains(lowered: str) -> list[str]:
    domains: list[str] = []
    if any(
        w in lowered
        for w in (
            "kas ",
            "keuangan",
            "uang masuk",
            "uang keluar",
            "pemasukan",
            "pengeluaran",
            "penghasilan",
            "pendapatan",
            "transaksi",
            "pembayaran",
            "arus kas",
            "omzet",
            "qris",
            "tunai",
            "transfer",
            "profit",
            "surplus",
            "defisit",
            "rekap",
            "penjualan",
            "ramai",
            "sepi",
        )
    ) or re.search(r"\buang\b", lowered):
        domains.append("sql_finance")
    if any(
        w in lowered
        for w in ("menu", "porsi", "terlaris", "laku", "ramai", "sepi", "steak", "minuman", "dine", "bungkus", "penjualan", "penghasilan")
    ):
        domains.append("sql_menu_sales")
    if any(
        w in lowered
        for w in (
            "stok",
            "stock",
            "fifo",
            "expired",
            "kedaluwarsa",
            "kadaluwarsa",
            "kadaluarsa",
            "kedaluarsa",
            "menipis",
            "habis",
            "kritis",
            "batch",
            "sisa ",
            "ketersediaan",
            "hampir basi",
        )
    ):
        domains.append("sql_stock_status")
    if any(
        w in lowered
        for w in ("waste", "terbuang", "rusak", "busuk", "pemakaian", "mutasi", "barang masuk", "stok masuk", "aliran stok", "kerugian bahan")
    ):
        domains.append("sql_stock_flow")
    if any(
        w in lowered
        for w in (
            "prediksi",
            "saran beli",
            "disarankan",
            "rekomendasi",
            "daftar beli",
            "estimasi harga",
            "belanja",
            "anggaran",
            "budget",
            "mahal",
            "besok",
            "harga acuan",
        )
    ):
        domains.append("ml_prediction")
    if any(
        w in lowered
        for w in ("cara ", "bagaimana cara", "gimana cara", "fitur", "arti ", "apa itu", "panduan", "guidebook", "fungsi", "badge", "membaca", "baca ", "langkah")
    ):
        domains.append("rag_guidebook")
    return domains


def _parse_time_window_days(lowered: str) -> int:
    match = re.search(r"\b(\d{1,3})\s*hari\b", lowered)
    if match:
        return max(1, min(365, int(match.group(1))))
    if "bulan lalu" in lowered:
        return 60
    if "bulan" in lowered or "30 hari" in lowered:
        return 30
    if any(w in lowered for w in ("minggu lalu", "pekan lalu", "2 minggu", "dua minggu")):
        return 14
    if any(w in lowered for w in ("7 hari", "seminggu", "minggu ini", "pekan ini")):
        return 7
    if "kemarin" in lowered:
        return 2
    if "hari ini" in lowered or "sekarang" in lowered:
        return 1
    return 14


def _heuristic_route(message: str, history: list[dict[str, str]] | None = None) -> IntentPlan:
    # ponytail: lightweight keyword + history-inherit fallback when Model 1 router JSON fails or is unavailable.
    lowered = (message or "").lower()
    domains = _extract_domains(lowered)

    if not domains and history:
        for turn in reversed(history):
            if turn.get("role") == "user" and turn.get("content"):
                domains = _extract_domains(str(turn["content"]).lower())
                if domains:
                    break

    if not domains:
        if any(
            w in lowered
            for w in ("top", "terbesar", "tertinggi", "terlaris", "minggu", "bulan", "kemarin", "hari ini", "gimana", "bagaimana", "rekap", "ringkas")
        ):
            domains = ["sql_finance", "sql_menu_sales"]
        else:
            domains = ["rag_guidebook"]

    return IntentPlan(
        domains=domains[:4],  # type: ignore[arg-type]
        time_window_days=_parse_time_window_days(lowered),
        sub_question=message,
        out_of_domain=False,
        rejection_reason=None,
    )


def route_user_intent(
    message: str,
    settings: Settings,
    *,
    history: list[dict[str, str]] | None = None,
    llm_caller: Callable[..., LLMResult] | None = None,
) -> tuple[IntentPlan, str | None]:
    """Route user question using Model 1 structured output with keyword fallback."""
    caller = llm_caller or call_split_llm
    router_prompt = message
    recent_turns = trim_chat_history(
        history,
        max_messages=MAX_CHAT_HISTORY_MESSAGES,
        max_total_chars=1800,
        max_item_chars=240,
    )
    if recent_turns:
        ctx = "\n".join(f"{t['role']}: {t['content']}" for t in recent_turns)
        router_prompt = f"Konteks percakapan sebelumnya:\n{ctx}\n\nPertanyaan terbaru:\n{message}"

    res = caller(
        role="router",
        system_prompt=INTENT_ROUTER_SYSTEM_PROMPT,
        user_prompt=router_prompt,
        json_schema=STRICT_INTENT_ROUTER_SCHEMA,
        settings=settings,
        max_tokens=220,
    )
    if res.ok and res.raw_text:
        try:
            plan = IntentPlan.model_validate_json(res.raw_text)
            if not plan.out_of_domain and not plan.domains:
                plan = _heuristic_route(message, history=recent_turns)
            return plan, res.model_name
        except (ValidationError, json.JSONDecodeError):
            pass

    return _heuristic_route(message, history=recent_turns), None
