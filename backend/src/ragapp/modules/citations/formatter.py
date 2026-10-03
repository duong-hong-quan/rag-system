"""Locator helpers shared by retrieval, prompt building and citation mapping.

`legacy_locator_from_text` is the ONLY place allowed to regex chunk text for
positions; it exists solely for chunks ingested before `chunk_metadata` was
introduced (re-ingesting a document removes the need for it).
"""

import re
from typing import Any

from ragapp.modules.citations.locator import (
    ImageLocator,
    PageLocator,
    SectionLocator,
    SheetLocator,
    parse_locator,
)

AnyLocator = SheetLocator | PageLocator | SectionLocator | ImageLocator

_PAGE_REGEX = re.compile(r"\[Page\s+(\d+)\]", re.IGNORECASE)
_SHEET_REGEX = re.compile(r"#{2,3}\s*Sheet:\s*([^\n\r|>]+)", re.IGNORECASE)


def legacy_locator_from_text(text: str) -> AnyLocator | None:
    sheet = _SHEET_REGEX.search(text)
    if sheet:
        return SheetLocator(sheet=sheet.group(1).strip())
    pages = [int(p) for p in _PAGE_REGEX.findall(text)]
    if pages:
        return PageLocator(page_start=min(pages), page_end=max(pages))
    return None


def resolve_locator(chunk_metadata: dict[str, Any] | None, text: str) -> tuple[AnyLocator | None, bool]:
    """Returns (locator, is_legacy). Prefers the persisted locator."""
    persisted = parse_locator((chunk_metadata or {}).get("locator"))
    if persisted is not None:
        return persisted, False
    return legacy_locator_from_text(text), True


def breadcrumb(locator: AnyLocator | None) -> list[str]:
    """Data-only trail (no UI wording) — the frontend localises around it."""
    if locator is None:
        return []
    if isinstance(locator, SheetLocator):
        trail = [locator.sheet, *locator.section_path]
        if locator.range:
            trail.append(locator.range)
        return trail
    if isinstance(locator, PageLocator):
        end = locator.page_end
        return [f"p.{locator.page_start}" if not end or end == locator.page_start else f"p.{locator.page_start}-{end}"]
    if isinstance(locator, SectionLocator):
        return list(locator.heading_path)
    return [locator.anchor_sheet or "", locator.anchor_cell or ""] if locator.anchor_sheet else []


def legacy_flat_fields(locator: AnyLocator | None) -> tuple[int | None, str | None]:
    """(page_number, sheet_name) for v1 consumers."""
    if isinstance(locator, PageLocator):
        return locator.page_start, None
    if isinstance(locator, SheetLocator):
        return None, locator.sheet
    if isinstance(locator, ImageLocator):
        return locator.anchor_page, locator.anchor_sheet
    return None, None


def prompt_source_header(metadata: dict[str, Any]) -> str:
    """English, key=value header placed above each numbered source in the prompt."""
    parts: list[str] = []
    if title := metadata.get("document_title"):
        parts.append(f"document={title}")
    if file_name := metadata.get("file_name"):
        parts.append(f"file={file_name}")
    locator = parse_locator(metadata.get("locator"))
    if isinstance(locator, SheetLocator):
        parts.append(f"sheet={locator.sheet}")
        if locator.range:
            parts.append(f"cells={locator.range}")
        if locator.section_path:
            parts.append(f"section={' > '.join(locator.section_path)}")
    elif isinstance(locator, PageLocator):
        end = locator.page_end
        span = str(locator.page_start) if not end or end == locator.page_start else f"{locator.page_start}-{end}"
        parts.append(f"page={span}")
    elif isinstance(locator, SectionLocator) and locator.heading_path:
        parts.append(f"section={' > '.join(locator.heading_path)}")
    else:
        if sheet := metadata.get("sheet_name"):
            parts.append(f"sheet={sheet}")
        if page := metadata.get("page_number"):
            parts.append(f"page={page}")
    if metadata.get("deprecated"):
        parts.append("status=DEPRECATED")
    return f"[{' | '.join(parts)}]\n" if parts else ""
