import pytest

from ragapp.rewriting.prompt_rewriter import (
    PromptRewriter,
    clean_conversational_words,
    expand_spec_technical_terms,
)


@pytest.mark.asyncio
async def test_prompt_rewriter_expands_screen_codes_and_spec_terms():
    rewriter = PromptRewriter()
    query = "Màn hình Login (SCREEN-000) có những trường nào và điều kiện validate ra sao?"
    rewritten = await rewriter.rewrite(query)

    # Must contain canonical screen code
    assert "SCREEN-000" in rewritten
    # Must expand validation terms
    assert "validate" in rewritten or "check" in rewritten
    # Must remove colloquial filler words
    assert "những" not in rewritten.split()
    assert "nào" not in rewritten.split()
    assert "sao" not in rewritten.split()


@pytest.mark.asyncio
async def test_prompt_rewriter_normalizes_screen_format():
    rewriter = PromptRewriter()
    query = "màn hình screen 001 chức năng gì"
    rewritten = await rewriter.rewrite(query)

    assert "SCREEN-001" in rewritten


def test_clean_conversational_words():
    raw = "hãy cho tôi biết thông tin về dự án này có những gì"
    cleaned = clean_conversational_words(raw)

    assert "thông tin" in cleaned
    assert "dự án" in cleaned
    assert "tôi" not in cleaned.split()
    assert "những" not in cleaned.split()


def test_expand_spec_technical_terms():
    expanded = expand_spec_technical_terms("kiểm tra điều kiện validate màn hình đăng nhập")

    assert "validate" in expanded
    assert "check" in expanded
    assert "bắt buộc" in expanded
    assert "login" in expanded
