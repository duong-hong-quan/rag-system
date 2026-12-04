"""Anthropic, OpenAI, Gemini and stub providers with faked SDK clients, plus the factory."""

from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import httpx
import openai
import pytest

from ragapp.core.config import get_settings
from ragapp.modules.generation import factory, gemini_provider
from ragapp.modules.generation.anthropic_provider import AnthropicProvider
from ragapp.modules.generation.base import int_opt
from ragapp.modules.generation.gemini_provider import GeminiProvider
from ragapp.modules.generation.openai_provider import OpenAIProvider
from ragapp.modules.generation.stub_provider import StubLLMProvider


@pytest.fixture
def settings_env(monkeypatch):
    for name in ("ANTHROPIC", "OPENAI", "GEMINI"):
        monkeypatch.setenv(f"RAGAPP_{name}_API_KEY", "unit-test-key")
    monkeypatch.setenv("RAGAPP_LLM_MODEL", "configured-model")
    get_settings.cache_clear()
    factory.get_llm_provider.cache_clear()
    yield monkeypatch
    get_settings.cache_clear()
    factory.get_llm_provider.cache_clear()


@pytest.fixture
def no_sleep(monkeypatch):
    sleep = AsyncMock()
    monkeypatch.setattr(gemini_provider.asyncio, "sleep", sleep)
    return sleep


@pytest.mark.parametrize(
    "name, cls",
    [
        ("anthropic", AnthropicProvider),
        ("openai", OpenAIProvider),
        ("gemini", GeminiProvider),
        ("stub", StubLLMProvider),
    ],
)
def test_factory_builds_the_configured_provider_once(settings_env, name, cls):
    settings_env.setenv("RAGAPP_LLM_PROVIDER", name)

    provider = factory.get_llm_provider()

    assert type(provider) is cls
    assert factory.get_llm_provider() is provider


@pytest.mark.parametrize("value, expected", [(5, 5), ("5", 100), (None, 100)])
def test_int_opt_only_accepts_integers(value, expected):
    assert int_opt({"k": value}, "k", 100) == expected


def _completion(content):
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])


def _delta(content):
    return SimpleNamespace(choices=[SimpleNamespace(delta=SimpleNamespace(content=content))])


async def _aiter(*items):
    for item in items:
        yield item


def _openai_like(provider, **create_kwargs):
    create = AsyncMock(**create_kwargs)
    provider._client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    return create


async def test_openai_complete_and_stream(settings_env):
    provider = OpenAIProvider()
    create = _openai_like(
        provider,
        side_effect=[
            _completion("hello"),
            _completion(None),
            _aiter(_delta("a"), _delta(None), _delta("b")),
        ],
    )

    assert await provider.complete("p", max_tokens=7) == "hello"
    assert create.await_args.kwargs == {
        "model": "configured-model",
        "max_tokens": 7,
        "messages": [{"role": "user", "content": "p"}],
    }
    assert await provider.complete("p") == ""
    assert create.await_args.kwargs["max_tokens"] == 4096
    assert [t async for t in provider.stream("p")] == ["a", "b"]
    assert create.await_args.kwargs["stream"] is True


async def test_anthropic_complete_joins_text_blocks_and_streams(settings_env):
    provider = AnthropicProvider(model="override")
    blocks = [
        SimpleNamespace(type="text", text="Hel"),
        SimpleNamespace(type="thinking", text="secret"),
        SimpleNamespace(type="text", text="lo"),
    ]
    create = AsyncMock(return_value=SimpleNamespace(content=blocks))
    stream_calls = []

    @asynccontextmanager
    async def stream(**kwargs):
        stream_calls.append(kwargs)
        yield SimpleNamespace(text_stream=_aiter("x", "y"))

    provider._client = SimpleNamespace(messages=SimpleNamespace(create=create, stream=stream))

    assert await provider.complete("p") == "Hello"
    assert create.await_args.kwargs == {
        "model": "override",
        "max_tokens": 1024,
        "messages": [{"role": "user", "content": "p"}],
    }
    assert [t async for t in provider.stream("q", max_tokens=9)] == ["x", "y"]
    assert stream_calls[0]["max_tokens"] == 9
    assert stream_calls[0]["messages"] == [{"role": "user", "content": "q"}]


# --- Gemini ---------------------------------------------------------------------

_REQUEST = httpx.Request("POST", "https://llm.example.test/chat/completions")


def _status_error(cls, status, message):
    return cls(message, response=httpx.Response(status, request=_REQUEST), body=None)


def _connection_error():
    return openai.APIConnectionError(request=_REQUEST)


def _gemini(fallback_models=("backup",)):
    provider = GeminiProvider(model="primary")
    provider._get_candidate_models = lambda: ["primary", *fallback_models]
    return provider


def _models(create):
    return [c.kwargs["model"] for c in create.await_args_list]


async def test_gemini_retries_transient_error_on_the_same_model(settings_env, no_sleep):
    provider = _gemini()
    create = _openai_like(provider, side_effect=[_connection_error(), _completion("ok")])

    assert await provider.complete("p") == "ok"

    assert _models(create) == ["primary", "primary"]
    assert (provider.last_model, provider.last_error) == ("primary", None)
    no_sleep.assert_awaited_once()


async def test_gemini_empty_content_moves_to_next_model(settings_env, no_sleep):
    provider = _gemini()
    create = _openai_like(provider, side_effect=[_completion(""), _completion("from backup")])

    assert await provider.complete("p") == "from backup"

    assert _models(create) == ["primary", "backup"]
    assert provider.last_model == "backup"


async def test_gemini_unknown_model_falls_back_without_retrying(settings_env, no_sleep):
    provider = _gemini()
    create = _openai_like(
        provider,
        side_effect=[_status_error(openai.NotFoundError, 404, "no model"), _completion("ok")],
    )

    assert await provider.complete("p") == "ok"

    assert _models(create) == ["primary", "backup"]
    no_sleep.assert_not_awaited()


@pytest.mark.parametrize(
    "error",
    [_status_error(openai.AuthenticationError, 401, "bad key"), ValueError("boom")],
    ids=["fatal-api-error", "unexpected"],
)
async def test_gemini_fatal_errors_stop_immediately(settings_env, no_sleep, error):
    provider = _gemini()
    create = _openai_like(provider, side_effect=error)

    answer = await provider.complete("p")

    assert answer.startswith("Đã xảy ra lỗi")
    assert _models(create) == ["primary"]
    assert provider.last_model is None
    assert provider.last_error.startswith(type(error).__name__)


@pytest.mark.parametrize(
    "error, marker",
    [
        (_status_error(openai.InternalServerError, 503, "high demand"), "503 Service Unavailable"),
        (_status_error(openai.RateLimitError, 429, "quota"), "429 Rate Limit"),
    ],
)
async def test_gemini_exhausting_all_models_reports_the_last_error(
    settings_env, no_sleep, error, marker
):
    provider = _gemini()
    create = _openai_like(provider, side_effect=error)

    assert marker in await provider.complete("p")

    assert _models(create) == ["primary", "primary", "backup", "backup"]
    assert provider.last_error.startswith(type(error).__name__)


async def test_gemini_all_empty_reports_exhaustion(settings_env, no_sleep):
    provider = _gemini()
    _openai_like(provider, side_effect=[_completion(None), _completion("")])

    assert "All Gemini models exhausted" in await provider.complete("p")
    assert "All Gemini models exhausted" in provider.last_error


async def _collect(provider):
    return [t async for t in provider.stream("p", max_tokens=11)]


async def test_gemini_stream_yields_deltas_and_stops_after_first_success(settings_env, no_sleep):
    provider = _gemini()
    create = _openai_like(
        provider,
        side_effect=[_aiter(_delta("a"), SimpleNamespace(choices=[]), _delta(""), _delta("b"))],
    )

    assert await _collect(provider) == ["a", "b"]
    assert create.await_args.kwargs["stream"] is True
    assert create.await_args.kwargs["max_tokens"] == 11
    assert _models(create) == ["primary"]


async def test_gemini_stream_retries_before_output_then_falls_back(settings_env, no_sleep):
    provider = _gemini(("second", "third"))
    create = _openai_like(
        provider,
        side_effect=[
            _connection_error(),
            _connection_error(),
            _aiter(),
            _aiter(_delta("done")),
        ],
    )

    assert await _collect(provider) == ["done"]
    assert _models(create) == ["primary", "primary", "second", "third"]
    no_sleep.assert_awaited_once()


async def test_gemini_stream_skips_overloaded_status(settings_env, no_sleep):
    provider = _gemini()
    create = _openai_like(
        provider,
        side_effect=[_status_error(openai.NotFoundError, 404, "gone"), _aiter(_delta("ok"))],
    )

    assert await _collect(provider) == ["ok"]
    assert _models(create) == ["primary", "backup"]


@pytest.mark.parametrize(
    "error",
    [_status_error(openai.BadRequestError, 400, "bad"), KeyError("k")],
    ids=["fatal-api-error", "unexpected"],
)
async def test_gemini_stream_fatal_errors_yield_one_message(settings_env, no_sleep, error):
    provider = _gemini()
    create = _openai_like(provider, side_effect=error)

    chunks = await _collect(provider)

    assert len(chunks) == 1 and chunks[0].startswith("Đã xảy ra lỗi")
    assert _models(create) == ["primary"]


async def test_gemini_stream_exhaustion_yields_friendly_message(settings_env, no_sleep):
    provider = _gemini(())
    _openai_like(provider, side_effect=_connection_error())

    chunks = await _collect(provider)

    assert len(chunks) == 1 and "Connection error" in chunks[0]


def test_candidate_models_do_not_repeat_the_primary(settings_env):
    primary = gemini_provider.FALLBACK_GEMINI_MODELS[1]
    models = GeminiProvider(model=primary)._get_candidate_models()

    assert models[0] == primary
    assert len(models) == len(set(models)) == len(gemini_provider.FALLBACK_GEMINI_MODELS)


# --- stub -----------------------------------------------------------------------


async def test_stub_echoes_sources_without_markers_before_headings():
    prompt = "Intro\n\nSources:\n[1] ### Sheet: A\nrow\n\n[2] plain text\n\nQuestion: q\n\nAnswer:"
    stub = StubLLMProvider()

    answer = await stub.complete(prompt)

    assert "### Sheet: A\nrow\n\n---\n\n[2] plain text" in answer
    assert "[1] ###" not in answer
    assert "".join([line async for line in stub.stream(prompt)]) == answer


@pytest.mark.parametrize("prompt", ["hello", "Sources: none given"])
async def test_stub_without_a_sources_block(prompt):
    assert (await StubLLMProvider().complete(prompt)).startswith("[stub answer]")


def test_gemini_client_targets_google_and_tolerates_a_missing_key(monkeypatch):
    client = MagicMock()
    monkeypatch.setattr(gemini_provider, "AsyncOpenAI", client)
    monkeypatch.setattr(
        gemini_provider,
        "get_settings",
        lambda: SimpleNamespace(gemini_api_key=None, llm_model="m", gemini_fallback=False),
    )

    GeminiProvider()

    assert client.call_args.kwargs["api_key"] == "placeholder"
    assert client.call_args.kwargs["base_url"].startswith(
        "https://generativelanguage.googleapis.com/"
    )
