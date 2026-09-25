"""Caller identity -> access-tag resolution.

MVP simplification (documented open risk in the implementation plan): a static
user->tags table stands in for enterprise SSO/IAM, which is out of scope. Every
retriever and the ingestion metadata extractor must agree on this tag vocabulary.
"""

from dataclasses import dataclass

from fastapi import Header, HTTPException

# Identity->access-tag directory for default users and simulation personas.
_USER_ACCESS_TAGS: dict[str, list[str]] = {
    "demo-user": ["public", "internal"],
    "demo-admin": ["public", "internal", "confidential"],
    "u1": ["public", "internal", "CS-Frontline", "Tier-1 CS"],
    "u2": ["public", "internal", "CS-Frontline", "Billing-Tier2", "Confidential"],
    "u3": ["public", "internal"],
    "u4": ["public"],
}


@dataclass(frozen=True)
class CallerIdentity:
    user_id: str
    access_tags: list[str]


async def resolve_caller_identity(
    authorization: str | None = Header(default=None),
    x_user_id: str = Header(default="demo-user"),
    x_access_tags: str | None = Header(default=None),
) -> CallerIdentity:
    """FastAPI dependency: resolves the caller's allowed access tags.

    Supports JWT Bearer token via `Authorization` header, explicit `x-access-tags` header,
    known user directory, or falls back to safe default tags (`public`, `internal`).
    """
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        if token:
            try:
                from ragapp.modules.auth.security import verify_access_token

                payload = verify_access_token(token)
                user_id = payload.get("email") or payload.get("sub") or x_user_id
                role = payload.get("role", "Member")
                tags = payload.get("access_tags")
                if not tags:
                    if role == "Admin":
                        tags = ["public", "internal", "confidential"]
                    else:
                        tags = ["public", "internal"]
                if x_access_tags:
                    override_tags = [t.strip() for t in x_access_tags.split(",") if t.strip()]
                    if override_tags:
                        tags = override_tags
                return CallerIdentity(user_id=user_id, access_tags=tags)
            except HTTPException:
                raise
            except Exception as e:
                raise HTTPException(status_code=401, detail=f"Invalid authentication token: {e}") from e

    if x_access_tags:
        tags = [t.strip() for t in x_access_tags.split(",") if t.strip()]
        if tags:
            return CallerIdentity(user_id=x_user_id, access_tags=tags)

    tags = _USER_ACCESS_TAGS.get(x_user_id)
    if tags is None:
        raise HTTPException(status_code=401, detail=f"Unknown user_id: {x_user_id}")
    return CallerIdentity(user_id=x_user_id, access_tags=tags)


