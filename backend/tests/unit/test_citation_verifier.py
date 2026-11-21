import pytest

from ragapp.modules.citations.verifier import (
    LexicalSupportJudge,
    LLMSupportJudge,
    split_claims,
    verify_answer,
)

EVIDENCE = {
    1: "Access requests to confidential systems must be logged with a timestamp and requester.",
    2: "Emergency access may bypass approval but must be logged within 24 hours.",
}


def test_split_claims_extracts_markers_and_skips_short_fragments():
    claims = split_claims(
        "Access requests must be logged with a timestamp [1]. Ok. "
        "Emergency access must be logged within 24 hours [1, 2]."
    )
    assert [c.markers for c in claims] == [(1,), (1, 2)]
    assert "[" not in claims[0].text


@pytest.mark.asyncio
async def test_verify_flags_unsupported_and_uncited_claims():
    answer = (
        "Access requests must be logged with a timestamp and requester [1].\n"
        "The security team reviews every log daily using quantum encryption [2].\n"
        "Emergency access is allowed without any approval flow at all."
    )
    rep = await verify_answer(answer, EVIDENCE, LexicalSupportJudge(0.6))
    assert rep.n_claims == 3
    assert rep.results[0].supported is True
    assert rep.results[1].supported is False
    assert rep.results[2].supported is None
    assert rep.unsupported_rate == 0.5
    assert rep.uncited_rate == pytest.approx(1 / 3)
    assert rep.citation_precision == 0.5


@pytest.mark.asyncio
async def test_missing_marker_is_reported_not_supported():
    rep = await verify_answer("Emergency access must be logged within 24 hours [9].", EVIDENCE, LexicalSupportJudge())
    assert rep.results[0].supported is False
    assert rep.results[0].missing_markers == (9,)


class _FakeLLM:
    def __init__(self, reply):
        self.reply, self.prompts = reply, []

    async def complete(self, prompt, **opts):
        self.prompts.append(prompt)
        return self.reply


@pytest.mark.asyncio
async def test_llm_judge_parses_yes_no():
    yes, no = _FakeLLM(" yes."), _FakeLLM("No, it does not")
    assert await LLMSupportJudge(yes).supports("claim", "evidence") is True
    assert await LLMSupportJudge(no).supports("claim", "evidence") is False
    assert "PASSAGE" in yes.prompts[0]
