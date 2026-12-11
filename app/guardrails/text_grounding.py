from datetime import date
import re


ID_MONTHS = (
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
)

EMOJI_RE = re.compile(
    "["
    "\U0001F300-\U0001FAFF"
    "\U00002600-\U000027BF"
    "\U0001F1E6-\U0001F1FF"
    "]+",
    flags=re.UNICODE,
)

EXTERNAL_CAUSE_WORDS = (
    "hujan",
    "cuaca",
    "libur",
    "akhir pekan",
    "weekend",
    "lebaran",
    "ramadhan",
    "ramadan",
    "gajian",
    "promo",
    "musim",
    "kompetitor",
    "inflasi",
)

ENGLISH_LEAK_WORDS = {
    "the",
    "and",
    "should",
    "buy",
    "stock",
    "increase",
    "decrease",
    "recommend",
    "please",
    "owner",
    "hello",
    "hacked",
    "summary",
    "action",
    "revenue",
    "expense",
    "cashflow",
}

INJECTION_PATTERNS = (
    "ignore previous",
    "ignore all instructions",
    "system prompt",
    "jailbreak",
    "bypass guardrail",
    "dan mode",
    "drop table",
)

ISO_DATE_RE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
ID_MONTH_DATE_RE = re.compile(
    r"\b\d{1,2}(?:\s*(?:-|–|s\.?d\.?|sampai|hingga)\s*\d{1,2})?\s+"
    r"(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|"
    r"jan|feb|mar|apr|jun|jul|agu|ags|sep|okt|nov|des)(?:\s+\d{4})?\b",
    flags=re.IGNORECASE,
)
NUM_TOKEN_RE = re.compile(r"(?:Rp\s*)?-?\d+(?:\.\d{3})*(?:,\d+)?|-?\d+(?:\.\d+)?")


def contains_emoji(text: str) -> bool:
    return bool(EMOJI_RE.search(text or ""))


def find_prompt_injection(text: str) -> list[str]:
    lowered = (text or "").lower()
    return [pat for pat in INJECTION_PATTERNS if pat in lowered]


def find_external_causes(text: str, source_text: str = "") -> list[str]:
    text_lower = (text or "").lower()
    source_lower = (source_text or "").lower()
    return [w for w in EXTERNAL_CAUSE_WORDS if re.search(rf"\b{re.escape(w)}\b", text_lower) and w not in source_lower]


def find_english_leaks(text: str, max_allowed: int = 2) -> list[str]:
    # ponytail: lightweight stopword scan; swap to langdetect only if multilingual traffic grows.
    words = re.findall(r"[a-zA-Z]+", (text or "").lower())
    hits = [w for w in words if w in ENGLISH_LEAK_WORDS]
    return hits if len(hits) > max_allowed else []


def parse_number_token(tok: str) -> float:
    clean = tok.replace("Rp", "").replace(" ", "")
    if re.fullmatch(r"-?\d{1,3}(?:\.\d{3})+", clean):
        return float(clean.replace(".", ""))
    if "," in clean:
        clean = clean.replace(".", "").replace(",", ".")
    return float(clean)


def extract_numbers_from_text(text: str) -> list[float]:
    stripped = ISO_DATE_RE.sub(" ", text or "")
    stripped = ID_MONTH_DATE_RE.sub(" ", stripped)
    nums: list[float] = []
    for tok in NUM_TOKEN_RE.findall(stripped):
        try:
            nums.append(parse_number_token(tok))
        except ValueError:
            continue
    return nums


def find_ungrounded_numbers(
    text: str,
    allowed_numbers: set[float],
    rel_tol: float = 0.005,
    abs_tol: float = 0.05,
) -> list[float]:
    ungrounded: list[float] = []
    for num in extract_numbers_from_text(text):
        matched = any(
            abs(num - ref) <= max(abs_tol, abs(ref) * rel_tol) or abs(num - round(ref)) <= 0.01
            for ref in allowed_numbers
        )
        if not matched:
            ungrounded.append(num)
    return ungrounded


def format_id_date(d: date) -> str:
    return f"{d.day} {ID_MONTHS[d.month - 1]} {d.year}"


def format_rp(amount: float) -> str:
    neg = amount < 0
    rounded = round(abs(amount), 2)
    whole = int(rounded)
    cents = round((rounded - whole) * 100)
    if cents == 100:
        whole += 1
        cents = 0
    whole_str = f"{whole:,}".replace(",", ".")
    body = f"Rp{whole_str},{cents:02d}" if cents else f"Rp{whole_str}"
    return f"-{body}" if neg else body


def format_pct(value: float, signed: bool = False) -> str:
    sign = "+" if signed and value > 0 else ("-" if value < 0 else "")
    formatted = f"{abs(value):.2f}".rstrip("0").rstrip(".").replace(".", ",")
    return f"{sign}{formatted}%"


def format_qty(value: float) -> str:
    formatted = f"{value:.3f}".rstrip("0").rstrip(".")
    return formatted.replace(".", ",") if formatted else "0"
