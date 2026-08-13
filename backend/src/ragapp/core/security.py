"""Caller identity -> access-tag resolution.

MVP simplification (documented open risk in the implementation plan): a static
user->tags table stands in for enterprise SSO/IAM, which is out of scope. Every
retriever and the ingestion metadata extractor must agree on this tag vocabulary.
"""

from dataclasses import dataclass

from fastapi import Header, HTTPException

# Placeholder identity->access-tag directory. Replace with a real IAM/user store.
_USER_ACCESS_TAGS: dict[str, list[str]] = {
    "demo-user": ["public", "internal"],
    "demo-admin": ["public", "internal", "confidential"],
}


@dataclass(frozen=True)
class CallerIdentity:
    user_id: str
    access_tags: list[str]


async def resolve_caller_identity(x_user_id: str = Header(default="demo-user")) -> CallerIdentity:
    """FastAPI dependency: resolves the caller's allowed access tags.

    Header-based for the MVP; swap for JWT-claim extraction without changing
    any retrieval/ingestion code, since both consume `CallerIdentity.access_tags`.
    """
    tags = _USER_ACCESS_TAGS.get(x_user_id)
    if tags is None:
        raise HTTPException(status_code=401, detail=f"Unknown user_id: {x_user_id}")
    return CallerIdentity(user_id=x_user_id, access_tags=tags)
