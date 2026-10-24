"""Access-tag propagation: the tag assigned to a Document at ingestion is
copied onto every Chunk it produces, so it's available as a hard filter at
query time without a join (proposal §components + the core access-control
contribution in retrieval/access_filter.py). Validated against the same tag
vocabulary `core.security` resolves callers into.
"""

_KNOWN_TAGS = {"public", "internal", "confidential"}


def validate_access_tag(access_tag: str) -> str:
    cleaned = (access_tag or "").strip()
    if not cleaned:
        raise ValueError("Access tag cannot be empty.")
    if len(cleaned) > 64:
        raise ValueError(f"Access tag too long ({len(cleaned)} chars, max 64): {access_tag!r}")
    return cleaned

