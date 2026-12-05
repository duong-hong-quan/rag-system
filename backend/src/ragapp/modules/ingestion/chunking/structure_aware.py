"""Structure-aware chunking.

* `StructureAwareChunker` packs IR blocks (see `ragapp.modules.ingestion.ir`)
  into chunks. Tables are split into groups of whole rows, each chunk repeating
  the sheet context, section path and header row, and carrying the exact cell
  range of the rows it contains. Text/image blocks of the same group+section
  are packed together. Every chunk gets a canonical locator in its metadata.

* `attach_text_locators` covers parsers that still emit flat text (PDF, DOCX,
  Markdown, plain text): it walks fixed-window chunks in order and records the
  page span (`[Page N]` markers) or heading path active for each chunk, once,
  at ingestion time.
"""

import re
from typing import Any

from ragapp.modules.citations.locator import a1_range, column_letter, parse_a1
from ragapp.modules.ingestion.chunking.base import TextChunk
from ragapp.modules.ingestion.ir import Block


def _tokens(text: str) -> int:
    return len(text.split())


def _md_cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", "<br>")


def _md_table(headers: list[str], rows: list[list[str]]) -> str:
    lines = ["| " + " | ".join(_md_cell(h) for h in headers) + " |"]
    lines.append("| " + " | ".join("---" for _ in headers) + " |")
    lines.extend("| " + " | ".join(_md_cell(v) for v in r) + " |" for r in rows)
    return "\n".join(lines)


def _prefix(block: Block) -> str:
    """Context repeated at the top of every chunk so each chunk is self-describing
    for both the embedding model and the LLM."""
    lines: list[str] = []
    loc = block.locator
    if loc.get("kind") == "sheet":
        lines.append(f"### Sheet: {loc.get('sheet')}")
    elif loc.get("kind") == "page":
        lines.append(f"[Page {loc.get('page_start')}]")
    if block.context:
        lines.append(
            "> " + " | ".join(f"**{k}**: {v}".replace("\n", " ") for k, v in block.context.items())
        )
    if block.section_path:
        lines.append("#### " + " > ".join(block.section_path))
    return "\n".join(lines)


class StructureAwareChunker:
    def __init__(self, max_tokens: int = 300) -> None:
        self._max_tokens = max_tokens

    @property
    def max_tokens(self) -> int:
        return self._max_tokens

    def chunk_blocks(self, blocks: list[Block]) -> list[TextChunk]:
        drafts: list[tuple[str, dict[str, Any]]] = []
        pending: list[Block] = []

        def flush_pending() -> None:
            if pending:
                drafts.extend(self._pack_flow(list(pending)))
                pending.clear()

        for block in blocks:
            if block.type == "table" and block.table is not None:
                flush_pending()
                drafts.extend(self._split_table(block))
                continue
            if pending and (
                pending[-1].group != block.group or pending[-1].section_path != block.section_path
            ):
                flush_pending()
            pending.append(block)
        flush_pending()

        return [TextChunk(index=i, text=text, metadata=meta) for i, (text, meta) in enumerate(drafts)]

    # ------------------------------------------------------------- tables
    def _split_table(self, block: Block) -> list[tuple[str, dict[str, Any]]]:
        table = block.table
        assert table is not None
        prefix = _prefix(block)
        # The floor keeps a long context prefix from starving the row budget.
        floor = max(self._max_tokens // 4, 8)
        budget = max(self._max_tokens - _tokens(prefix) - _tokens(" ".join(table.headers)), floor)

        groups: list[list[int]] = []
        current: list[int] = []
        used = 0
        for idx, row in enumerate(table.rows):
            cost = _tokens(" ".join(row)) + 1
            if current and used + cost > budget:
                groups.append(current)
                current, used = [], 0
            current.append(idx)
            used += cost
        if current:
            groups.append(current)
        if not groups:  # header-only table
            groups = [[]]

        out: list[tuple[str, dict[str, Any]]] = []
        for group in groups:
            rows = [table.rows[i] for i in group]
            row_numbers = [table.row_numbers[i] for i in group]
            first_row = row_numbers[0] if row_numbers else (table.header_row or 1)
            last_row = row_numbers[-1] if row_numbers else first_row
            item_key = None
            if table.key_col is not None and rows:
                keys = [r[table.key_col] for r in rows if r[table.key_col]]
                if keys:
                    item_key = keys[0] if len(keys) == 1 else f"{keys[0]}-{keys[-1]}"
            locator = {
                **block.locator,
                "range": a1_range(first_row, table.col_start, last_row, table.col_end),
                "row_start": first_row,
                "row_end": last_row,
                "item_key": item_key,
            }
            text = f"{prefix}\n{_md_table(table.headers, rows)}" if prefix else _md_table(table.headers, rows)
            out.append(
                (
                    text,
                    self._metadata(
                        [block],
                        locator,
                        table={"headers": table.headers, "rows": rows, "row_numbers": row_numbers},
                    ),
                )
            )
        return out

    # --------------------------------------------------------- text/images
    def _pack_flow(self, blocks: list[Block]) -> list[tuple[str, dict[str, Any]]]:
        prefix = _prefix(blocks[0])
        budget = max(self._max_tokens - _tokens(prefix), 60)
        out: list[tuple[str, dict[str, Any]]] = []
        batch: list[Block] = []
        batch_texts: list[str] = []
        used = 0

        def emit() -> None:
            if batch:
                body = "\n\n".join(batch_texts)
                text = f"{prefix}\n{body}" if prefix else body
                out.append((text, self._metadata(list(batch), self._union_locator(batch))))
                batch.clear()
                batch_texts.clear()

        for block in blocks:
            pieces = self._split_text(block.text, budget)
            for piece in pieces:
                cost = _tokens(piece)
                if batch and used + cost > budget:
                    emit()
                    used = 0
                batch.append(block)
                batch_texts.append(piece)
                used += cost
        emit()
        return out

    @staticmethod
    def _split_text(text: str, budget: int) -> list[str]:
        if _tokens(text) <= budget:
            return [text]
        pieces: list[str] = []
        current: list[str] = []
        used = 0
        for line in text.split("\n"):
            words = line.split()
            while len(words) > budget:  # a single huge line
                if current:
                    pieces.append("\n".join(current))
                    current, used = [], 0
                pieces.append(" ".join(words[:budget]))
                words = words[budget:]
            line = " ".join(words) if len(line.split()) != len(words) else line
            cost = len(words)
            if current and used + cost > budget:
                pieces.append("\n".join(current))
                current, used = [], 0
            current.append(line)
            used += cost
        if current:
            pieces.append("\n".join(current))
        return [p for p in pieces if p.strip()]

    @staticmethod
    def _union_locator(blocks: list[Block]) -> dict[str, Any]:
        first = dict(blocks[0].locator)
        if first.get("kind") == "page":
            return StructureAwareChunker._union_page(blocks, first)
        if first.get("kind") != "sheet":
            return first
        boxes = [b for b in (parse_a1(x.locator.get("range")) for x in blocks) if b]
        if not boxes:
            return first
        r0 = min(b[0] for b in boxes)
        c0 = min(b[1] for b in boxes)
        r1 = max(b[2] for b in boxes)
        c1 = max(b[3] for b in boxes)
        first.update(range=a1_range(r0, c0, r1, c1), row_start=r0, row_end=r1)
        return first

    @staticmethod
    def _union_page(blocks: list[Block], first: dict[str, Any]) -> dict[str, Any]:
        starts = [b.locator.get("page_start") or 0 for b in blocks]
        ends = [b.locator.get("page_end") or b.locator.get("page_start") or 0 for b in blocks]
        first.update(page_start=min(starts), page_end=max(ends))
        boxes = [b.locator.get("bbox") for b in blocks]
        if min(starts) == max(ends) and all(boxes):
            first["bbox"] = [
                min(bx[0] for bx in boxes if bx),
                min(bx[1] for bx in boxes if bx),
                max(bx[2] for bx in boxes if bx),
                max(bx[3] for bx in boxes if bx),
            ]
        else:
            # A bbox is only meaningful on a single page; keep the first one.
            first["bbox"] = boxes[0]
        return first

    @staticmethod
    def _metadata(
        blocks: list[Block], locator: dict[str, Any], table: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        head = blocks[0]
        media: list[str] = []
        for b in blocks:
            media.extend(u for u in b.media_urls if u not in media)
        return {
            "locator": locator,
            "section_path": head.section_path,
            "sheet_context": head.context,
            "table": table,
            "deprecated": any(b.deprecated for b in blocks),
            "confidence": min(b.confidence for b in blocks),
            "block_types": sorted({b.type for b in blocks}),
            "media_urls": media,
        }


# ---------------------------------------------------------------- flat text
_PAGE_RE = re.compile(r"\[Page\s+(\d+)\]", re.IGNORECASE)
_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
_PAGINATED_FORMATS = {"pdf"}


def attach_text_locators(chunks: list[TextChunk], source_format: str) -> list[TextChunk]:
    """Adds a page or section locator to chunks produced from flat text."""
    result: list[TextChunk] = []
    if source_format in _PAGINATED_FORMATS:
        current_page: int | None = None
        for chunk in chunks:
            text = chunk.text
            markers = [(m.start(), int(m.group(1))) for m in _PAGE_RE.finditer(text)]
            pages: list[int] = []
            leading = text[: markers[0][0]] if markers else text
            if leading.strip() and current_page is not None:
                pages.append(current_page)
            pages.extend(p for _, p in markers)
            if markers:
                current_page = markers[-1][1]
            meta = dict(chunk.metadata)
            if pages:
                meta["locator"] = {
                    "kind": "page",
                    "page_start": min(pages),
                    "page_end": max(pages),
                    "bbox": None,
                }
            result.append(TextChunk(index=chunk.index, text=text, metadata=meta))
        return result

    stack: list[tuple[int, str]] = []
    for chunk in chunks:
        heading_path_at_start = [title for _, title in stack]
        first_heading_seen = False
        for line in chunk.text.splitlines():
            m = _HEADING_RE.match(line.strip())
            if not m:
                if line.strip():
                    first_heading_seen = True  # content precedes any new heading
                continue
            level, title = len(m.group(1)), m.group(2).strip()
            stack = [(lv, t) for lv, t in stack if lv < level] + [(level, title)]
            if not first_heading_seen:
                heading_path_at_start = [t for _, t in stack]
        meta = dict(chunk.metadata)
        meta["locator"] = {
            "kind": "section",
            "heading_path": heading_path_at_start,
            "block_index": chunk.index,
            "line_start": None,
            "line_end": None,
        }
        meta["section_path"] = heading_path_at_start
        result.append(TextChunk(index=chunk.index, text=chunk.text, metadata=meta))
    return result


__all__ = ["StructureAwareChunker", "attach_text_locators", "column_letter"]
