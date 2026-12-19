from typing import Any, Sequence


MAX_CHAT_HISTORY_MESSAGES = 10


def trim_chat_history(
    history: Sequence[dict[str, Any]] | None,
    *,
    max_messages: int = MAX_CHAT_HISTORY_MESSAGES,
    max_total_chars: int = 5200,
    max_item_chars: int = 1000,
) -> list[dict[str, str]]:
    """Return up to max_messages latest valid turns within a total character budget."""
    if not history or max_messages <= 0 or max_total_chars <= 0 or max_item_chars <= 0:
        return []

    cleaned: list[dict[str, str]] = []
    for turn in history:
        if not isinstance(turn, dict):
            continue
        role = turn.get("role")
        content = str(turn.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            cleaned.append({"role": role, "content": content[:max_item_chars]})

    selected: list[dict[str, str]] = []
    used_chars = 0
    for turn in reversed(cleaned[-max_messages:]):
        text = turn["content"]
        if not selected:
            clipped = text[:max_total_chars]
            selected.append({"role": turn["role"], "content": clipped})
            used_chars = len(clipped)
            continue
        if used_chars + len(text) > max_total_chars:
            break
        selected.append(turn)
        used_chars += len(text)

    selected.reverse()
    return selected
