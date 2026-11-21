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


VI_CONVERSATIONAL_STOPWORDS = {
    "có", "những", "nào", "và", "hoặc", "của", "ở", "tại", "trong", "cho", "với",
    "ra", "sao", "thế", "là", "gì", "như", "các", "được", "này", "đó", "kia",
    "làm", "thì", "bao", "nhiêu", "hãy", "tôi", "biết", "về", "cần", "giúp",
    "hỏi", "xem", "xin", "ơi", "ạ", "nhé", "nhỉ",
}


def expand_spec_technical_terms(query: str) -> str:
    """Expands technical terminology, screen identifiers, and synonyms to ensure structured

    specs and technical documentation match user queries regardless of colloquial wording.
    """
    expanded_parts = [query]

    # Normalize and boost screen codes e.g. 'SCREEN 000', 'screen-000', 'Screen000' -> canonical 'SCREEN-000'
    screen_matches = re.findall(r"\b(?:SCREEN|Screen|screen)[-\s]?(\d{1,3})\b", query)
    for num in screen_matches:
        canonical_code = f"SCREEN-{int(num):03d}"
        # Repeat canonical code twice to amplify BM25 term frequency in specs
        expanded_parts.extend([canonical_code, canonical_code])

    q_lower = query.lower()
    # Validation & check conditions
    if any(k in q_lower for k in ["validate", "điều kiện", "kiểm tra", "check", "bắt buộc"]):
        expanded_parts.extend(["check", "validate", "bắt buộc"])
    # Fields & columns
    if any(k in q_lower for k in ["trường", "field", "cột", "mục", "phần tử"]):
        expanded_parts.extend(["field", "name"])
    # Authentication & Login
    if "đăng nhập" in q_lower and "login" not in q_lower:
        expanded_parts.append("login")
    elif "login" in q_lower and "đăng nhập" not in q_lower:
        expanded_parts.append("đăng nhập")
    # Password
    if "mật khẩu" in q_lower and "password" not in q_lower:
        expanded_parts.append("password")
    elif "password" in q_lower and "mật khẩu" not in q_lower:
        expanded_parts.append("mật khẩu")
    # Button & actions
    if "nút" in q_lower and "button" not in q_lower:
        expanded_parts.append("button")
    elif "button" in q_lower and "nút" not in q_lower:
        expanded_parts.append("nút")

    return " ".join(dict.fromkeys(expanded_parts))


def clean_conversational_words(query: str) -> str:
    """Strips colloquial Vietnamese filler stopwords so that full-text search and dense retrieval

    are not polluted with conversational noise that penalizes concise technical tables.
    """
    tokens = query.split()
    kept = []
    for t in tokens:
        stripped = t.lower().strip("()?,.:;\"'")
        # Keep technical identifiers, hyphens, and non-stopwords
        if stripped not in VI_CONVERSATIONAL_STOPWORDS or "-" in t or t.isupper():
            kept.append(t)
    return " ".join(kept)


class PromptRewriter:
    async def rewrite(self, query: str, history: list[dict] | None = None) -> str:
        # Standardize Vietnamese decomposed unicode (NFD) to precomposed (NFC)
        nfc_query = unicodedata.normalize("NFC", query)
        normalized = re.sub(r"\s+", " ", nfc_query).strip()
        expanded_dates = expand_query_dates(normalized)
        expanded_terms = expand_spec_technical_terms(expanded_dates)
        cleaned = clean_conversational_words(expanded_terms)
        final_query = cleaned if cleaned.strip() else normalized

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
                                final_query = f"{final_query} {' '.join(new_tickets)}"
                        break

        return final_query




class NoOpRewriter:
    """Returns the query untouched; the true "no rewrite" ablation arm."""

    async def rewrite(self, query: str, history: list[dict] | None = None) -> str:
        return query
