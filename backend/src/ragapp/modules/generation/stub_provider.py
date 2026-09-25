"""Deterministic, zero-cost provider for local dev / tests / offline fallback — no network call, no API key needed."""

import re
from collections.abc import AsyncIterator


class StubLLMProvider:
    async def complete(self, prompt: str, **opts: object) -> str:
        # Extract sources block if present
        if "Sources:" in prompt:
            sources_match = re.search(r"Sources:\n(.*?)\n\nQuestion:", prompt, re.DOTALL)
            if sources_match:
                sources_text = sources_match.group(1).strip()

                # Clean up leading citation markers [n] from markdown headers so react-markdown parses them correctly
                cleaned_passages = []
                for passage_chunk in sources_text.split("\n\n"):
                    cleaned = re.sub(r"^\[\d+\]\s*(?=#)", "", passage_chunk)
                    cleaned_passages.append(cleaned)

                body = "\n\n---\n\n".join(cleaned_passages)
                return (
                    "**[Chế độ Offline / Local Extraction]** Dưới đây là kết quả trích xuất trực tiếp từ ngữ cảnh tài liệu [1]:\n\n"
                    f"{body}"
                )
        return "[stub answer] Đây là câu trả lời thử nghiệm offline (Stub Mode) không cần gọi LLM bên ngoài."


    async def stream(self, prompt: str, **opts: object) -> AsyncIterator[str]:
        response_text = await self.complete(prompt)
        for line in response_text.splitlines(keepends=True):
            yield line

