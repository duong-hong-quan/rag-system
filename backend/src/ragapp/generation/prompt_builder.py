"""Builds the grounded-generation prompt from the query and retrieved passages.
Each passage is given an explicit numeric marker so `citation_mapper` can
recover a str->source mapping from the model's inline citation output."""

from ragapp.retrieval.base import ScoredPassage

_SYSTEM_INSTRUCTIONS = (
    "Bạn là trợ lý AI trả lời câu hỏi dựa trên các tài liệu nội bộ được cung cấp.\n"
    "HƯỚNG DẪN QUAN TRỌNG:\n"
    "1. Hãy trả lời câu hỏi bằng tiếng Việt một cách rõ ràng, đầy đủ, mạch lạc và sử dụng định dạng Markdown (tiêu đề, gạch đầu dòng, in đậm).\n"
    "2. Chỉ sử dụng thông tin có trong các đoạn văn bản nguồn được đánh số [n] bên dưới. Trích dẫn nguồn dạng [n] ngay sau câu hoặc ý tương ứng.\n"
    "3. Đảm bảo câu trả lời hoàn chỉnh, KHÔNG ngắt chừng giữa câu.\n"
    "4. Nếu thông tin trong các nguồn không đủ để trả lời, hãy thông báo rõ ràng bằng tiếng Việt."
)


def build_prompt(query: str, passages: list[ScoredPassage]) -> str:
    sources_block = "\n\n".join(
        f"[{i}] {passage.text}" for i, passage in enumerate(passages, start=1)
    )
    return f"{_SYSTEM_INSTRUCTIONS}\n\nSources:\n{sources_block}\n\nQuestion: {query}\n\nAnswer:"
