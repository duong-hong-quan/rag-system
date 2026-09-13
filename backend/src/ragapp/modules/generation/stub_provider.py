"""Deterministic, zero-cost provider for local dev / tests / offline fallback — no network call, no API key needed."""

from collections.abc import AsyncIterator
import re


class StubLLMProvider:
    async def complete(self, prompt: str, **opts: object) -> str:
        # Extract sources block if present
        if "Sources:" in prompt:
            sources_match = re.search(r"Sources:\n(.*?)\n\nQuestion:", prompt, re.DOTALL)
            if sources_match:
                sources_text = sources_match.group(1).strip()
                return (
                    "**[Chế độ Offline / Local Extraction]** Dưới đây là kết quả trích xuất trực tiếp từ ngữ cảnh tài liệu [1]:\n\n"
                    f"{sources_text}"
                )
        return "[stub answer] Đây là câu trả lời thử nghiệm offline (Stub Mode) không cần gọi LLM bên ngoài."

    async def stream(self, prompt: str, **opts: object) -> AsyncIterator[str]:
        response_text = await self.complete(prompt)
        for line in response_text.splitlines(keepends=True):
            yield line

