"""Access-tag propagation: the tag assigned to a Document at ingestion is
copied onto every Chunk it produces, so it's available as a hard filter at
query time without a join (proposal §components + the core access-control
contribution in retrieval/access_filter.py). Validated against the same tag
vocabulary `core.security` resolves callers into.
"""

_KNOWN_TAGS = {"public", "internal", "confidential"}


def validate_access_tag(access_tag: str) -> str:
    if access_tag not in _KNOWN_TAGS:
        raise ValueError(f"Unknown access tag: {access_tag!r}. Known tags: {_KNOWN_TAGS}")
    return access_tag
