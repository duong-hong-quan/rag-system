"""HttpOnly cookie helpers for secure access and refresh token management."""

from fastapi import Response

from ragapp.core.config import get_settings

ACCESS_TOKEN_COOKIE_NAME = "rag_access_token"
REFRESH_TOKEN_COOKIE_NAME = "rag_refresh_token"


def set_auth_cookies(
    response: Response,
    access_token: str,
    refresh_token: str | None = None,
) -> None:
    """Set HttpOnly, SameSite cookies for access token and refresh token."""
    settings = get_settings()

    access_max_age = settings.auth_jwt_access_expire_minutes * 60
    response.set_cookie(
        key=ACCESS_TOKEN_COOKIE_NAME,
        value=access_token,
        max_age=access_max_age,
        expires=access_max_age,
        path="/",
        domain=settings.auth_cookie_domain,
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite=settings.auth_cookie_samesite,
    )

    if refresh_token:
        refresh_max_age = settings.auth_jwt_refresh_expire_days * 86400
        response.set_cookie(
            key=REFRESH_TOKEN_COOKIE_NAME,
            value=refresh_token,
            max_age=refresh_max_age,
            expires=refresh_max_age,
            path="/",
            domain=settings.auth_cookie_domain,
            secure=settings.auth_cookie_secure,
            httponly=True,
            samesite=settings.auth_cookie_samesite,
        )


def clear_auth_cookies(response: Response) -> None:
    """Delete access token and refresh token HttpOnly cookies."""
    settings = get_settings()

    response.delete_cookie(
        key=ACCESS_TOKEN_COOKIE_NAME,
        path="/",
        domain=settings.auth_cookie_domain,
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite=settings.auth_cookie_samesite,
    )
    response.delete_cookie(
        key=REFRESH_TOKEN_COOKIE_NAME,
        path="/",
        domain=settings.auth_cookie_domain,
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite=settings.auth_cookie_samesite,
    )
