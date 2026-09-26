"""Lightweight, pragmatic default: normalizes whitespace/casing without any
model call, so the rewrite stage has near-zero latency cost until an
LLM-based rewriter is validated to help (proposal §components: "prompt-based
rewriting ... bridge the mismatch between informal phrasing and corpus
terminology" is a stretch beyond this normalization baseline)."""

import re
import unicodedata


def expand_query_dates(query: str) -> str:
    """Expands date representations in user queries into both ISO (YYYY-MM-DD)

    and Vietnamese/localized formats (DD/MM/YYYY) so that BM25 and vector retrieval
    can match document timestamps accurately regardless of the phrasing.
    """
    expanded_parts = [query]

    # Match DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY
    dmy_matches = re.findall(r"\b(\d{1,2})[/\-\.](\d{1,2})[/\-\.](\d{4})\b", query)
    for d, m, y in dmy_matches:
        iso_date = f"{y}-{int(m):02d}-{int(d):02d}"
        dmy_slash = f"{int(d):02d}/{int(m):02d}/{y}"
        if iso_date not in query:
            expanded_parts.append(iso_date)
        if dmy_slash not in query:
            expanded_parts.append(dmy_slash)

    # Match YYYY-MM-DD or YYYY/MM/DD
    ymd_matches = re.findall(r"\b(\d{4})[/\-\.](\d{1,2})[/\-\.](\d{1,2})\b", query)
    for y, m, d in ymd_matches:
        iso_date = f"{y}-{int(m):02d}-{int(d):02d}"
        dmy_slash = f"{int(d):02d}/{int(m):02d}/{y}"
        if iso_date not in query:
            expanded_parts.append(iso_date)
        if dmy_slash not in query:
            expanded_parts.append(dmy_slash)

    # Match MM/YYYY e.g. tháng 09/2026 or 9/2026
    my_matches = re.findall(r"(?:tháng\s+)?\b(\d{1,2})[/\-](\d{4})\b", query, flags=re.IGNORECASE)
    for m, y in my_matches:
        ym = f"{y}-{int(m):02d}"
        if ym not in query:
            expanded_parts.append(ym)

    return " ".join(dict.fromkeys(expanded_parts))


class PromptRewriter:
    async def rewrite(self, query: str, history: list[dict] | None = None) -> str:
        # Standardize Vietnamese decomposed unicode (NFD) to precomposed (NFC)
        nfc_query = unicodedata.normalize("NFC", query)
        normalized = re.sub(r"\s+", " ", nfc_query).strip()
        expanded = expand_query_dates(normalized)

        # Contextual resolution for follow-up queries if history is present
        if history:
            pronouns = {"nó", "đó", "này", "kìa", "anh ấy", "cô ấy", "họ", "it", "he", "she", "they", "this", "that", "these", "those"}
            query_words = set(query.lower().split())
            needs_context = bool(query_words & pronouns) or len(query.split()) <= 4
            if needs_context:
                for prev in reversed(history):
                    if prev.get("role") == "user" and prev.get("content"):
                        prev_content = prev["content"].strip()
                        # Extract ticket IDs e.g. #1234 or WP 567 from previous user message
                        ticket_matches = re.findall(r"(?:#\d+|ticket\s*\d+|wp\s*\d+)", prev_content, re.IGNORECASE)
                        if ticket_matches:
                            new_tickets = [t for t in ticket_matches if t.lower() not in query.lower()]
                            if new_tickets:
                                expanded = f"{expanded} {' '.join(new_tickets)}"
                        break

        return expanded


