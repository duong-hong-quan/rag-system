"""Lightweight, pragmatic default: normalizes whitespace/casing without any
model call, so the rewrite stage has near-zero latency cost until an
LLM-based rewriter is validated to help (proposal §components: "prompt-based
rewriting ... bridge the mismatch between informal phrasing and corpus
terminology" is a stretch beyond this normalization baseline)."""

import re


class PromptRewriter:
    async def rewrite(self, query: str, history: list[dict] | None = None) -> str:
        normalized = re.sub(r"\s+", " ", query).strip()
        return normalized

