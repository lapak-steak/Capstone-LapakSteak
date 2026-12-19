from datetime import date, datetime
import re
from typing import Any


ID_DAYS = (
    "Senin",
    "Selasa",
    "Rabu",
    "Kamis",
    "Jumat",
    "Sabtu",
    "Minggu",
)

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
    "increase",
    "decrease",
    "recommend",
    "please",
    "hello",
    "hacked",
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

ID_MONTH_LOOKUP: dict[str, int] = {
    "januari": 1,
    "jan": 1,
    "februari": 2,
    "feb": 2,
    "maret": 3,
    "mar": 3,
    "april": 4,
    "apr": 4,
    "mei": 5,
    "juni": 6,
    "jun": 6,
    "juli": 7,
    "jul": 7,
    "agustus": 8,
    "agu": 8,
    "ags": 8,
    "september": 9,
    "sep": 9,
    "oktober": 10,
    "okt": 10,
    "november": 11,
    "nov": 11,
    "desember": 12,
    "des": 12,
}

ISO_DATE_RE = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")
ID_MONTH_DATE_RE = re.compile(
    r"\b(\d{1,2})(?:\s*(?:-|–|s\.?d\.?|sampai|hingga)\s*(\d{1,2}))?\s+"
    r"(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|"
    r"jan|feb|mar|apr|jun|jul|agu|ags|sep|okt|nov|des)(?:\s+(\d{4}))?\b",
    flags=re.IGNORECASE,
)
NUM_TOKEN_RE = re.compile(r"(?:Rp\s*)?-?\d+(?:\.\d{3})*(?:,\d+)?|-?\d+(?:\.\d+)?")


def contains_emoji(text: str) -> bool:
    return bool(EMOJI_RE.search(text or ""))


def find_prompt_injection(text: str) -> list[str]:
    lowered = (text or "").lower()
    return [pat for pat in INJECTION_PATTERNS if pat in lowered]


def find_ungrounded_culinary_nouns(text: str, allowed_names: set[str] | list[str]) -> list[str]:
    lowered = (text or "").lower()
    normalized_names = [str(n or "").strip().lower() for n in allowed_names if str(n or "").strip()]
    hits: list[str] = []
    for noun in COMMON_CULINARY_NOUNS:
        if any(noun in name for name in normalized_names):
            continue
        if re.search(rf"\b{re.escape(noun)}\b", lowered):
            hits.append(noun)
    return hits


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


def extract_dates_from_text(text: str) -> set[str]:
    """Extract canonical ISO YYYY-MM-DD dates from ISO and full-year Indonesian date mentions."""
    found: set[str] = set()
    raw = text or ""
    for year_s, month_s, day_s in ISO_DATE_RE.findall(raw):
        try:
            found.add(date(int(year_s), int(month_s), int(day_s)).isoformat())
        except ValueError:
            continue

    for d1_s, d2_s, month_s, year_s in ID_MONTH_DATE_RE.findall(raw):
        if not year_s:
            continue
        month_num = ID_MONTH_LOOKUP.get(month_s.lower())
        if not month_num:
            continue
        year_num = int(year_s)
        for day_s in (d1_s, d2_s):
            if not day_s:
                continue
            try:
                found.add(date(year_num, month_num, int(day_s)).isoformat())
            except ValueError:
                continue
    return found


def find_ungrounded_dates(text: str, allowed_dates: set[str]) -> list[str]:
    return sorted(d for d in extract_dates_from_text(text) if d not in allowed_dates)


def format_id_date(d: date, include_day: bool = False) -> str:
    base = f"{d.day} {ID_MONTHS[d.month - 1]} {d.year}"
    return f"{ID_DAYS[d.weekday()]}, {base}" if include_day else base


def format_id_date_value(raw: Any, *, include_day: bool = True) -> str:
    if isinstance(raw, datetime):
        return format_id_date(raw.date(), include_day=include_day)
    if isinstance(raw, date):
        return format_id_date(raw, include_day=include_day)
    txt = str(raw or "").strip()[:10]
    if not txt:
        return ""
    try:
        return format_id_date(date.fromisoformat(txt), include_day=include_day)
    except ValueError:
        return str(raw or "").strip()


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
