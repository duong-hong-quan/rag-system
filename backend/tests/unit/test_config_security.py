import pytest

from ragapp.core.config import Settings


def _make(**kw):
    return Settings(_env_file=None, **kw)


def test_production_rejects_default_jwt_secret():
    with pytest.raises(ValueError, match="AUTH_JWT_SECRET"):
        _make(env="production")


def test_production_rejects_short_jwt_secret():
    with pytest.raises(ValueError):
        _make(env="production", auth_jwt_secret="short")


def test_production_accepts_strong_secret():
    s = _make(env="production", auth_jwt_secret="x" * 48)
    assert s.env == "production"


def test_development_allows_default_secret():
    assert _make(env="development").auth_jwt_secret.startswith("dev-only")
