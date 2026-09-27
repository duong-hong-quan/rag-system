"""Builds the grounded-generation prompt from the query and retrieved passages.
Each passage is given an explicit numeric marker so citation_mapper can
recover a str->source mapping from the model's inline citation output."""

from ragapp.modules.retrieval.base import ScoredPassage

_SYSTEM_INSTRUCTIONS = (
    "You are an enterprise AI assistant answering questions based strictly on provided internal documents.\n"
    "CRITICAL RULES:\n"
    "1. Answer clearly, accurately, and coherently using clean Markdown formatting (headings, bullet points, bold text).\n"
    "2. Always respond in the same language as the user's question (e.g. Vietnamese).\n"
    "3. Use ONLY facts directly supported by the numbered source passages [n] below. Cite sources as [n] immediately after every factual statement.\n"
    "   - When drawing information or images from multiple source passages, cite each corresponding source explicitly (e.g. [#1], [#2]).\n"
    "4. TEMPORAL / DATE STRICTNESS:\n"
    "   - If the user asks about a specific date, month, year, or time period (e.g. 'ngày 16/09/2026', 'tháng 9/2026'), examine the dates in the source passages carefully.\n"
    "   - If the sources DO NOT contain any tasks, tickets, or updates for that requested date or period, you MUST EXPLICITLY STATE that no records/updates were found for that specific date in the provided documents.\n"
    "   - NEVER substitute or report data from a different date or month (e.g. June 2026 or year 2024) as if it were the answer for the requested date.\n"
    "   - If you mention other available dates as background context, you must explicitly preface: 'Không tìm thấy dữ liệu ngày [X]. Tài liệu chỉ có dữ liệu ngày [Y]...'\n"
    "5. If the sources are completely insufficient or irrelevant, state clearly that the documentation does not contain enough information to answer the question.\n"
    "6. IMAGES & DIAGRAMS:\n"
    "   - When answering questions about UI screens, mockups, flowcharts, or architecture, if the retrieved source passages contain markdown image references (e.g. `![alt](url)`), you SHOULD embed the relevant image reference `![alt](url)` directly in your answer so the user can see the visual mockup or diagram alongside your explanation."
)


def _format_source_header(passage: ScoredPassage) -> str:
    meta = passage.metadata or {}
    parts = []
    if doc_title := meta.get("document_title"):
        parts.append(f"Tài liệu: {doc_title}")
    if file_name := meta.get("file_name"):
        parts.append(f"File: {file_name}")
    if sheet_name := meta.get("sheet_name"):
        parts.append(f"Sheet: {sheet_name}")
    if page_number := meta.get("page_number"):
        parts.append(f"Trang: {page_number}")
    if parts:
        return f"[{' | '.join(parts)}]\n"
    return ""


def build_prompt(query: str, passages: list[ScoredPassage]) -> str:
    sources_block = "\n\n".join(
        f"[{i}] {_format_source_header(passage)}{passage.text}"
        for i, passage in enumerate(passages, start=1)
    )
    return f"{_SYSTEM_INSTRUCTIONS}\n\nSources:\n{sources_block}\n\nQuestion: {query}\n\nAnswer:"
