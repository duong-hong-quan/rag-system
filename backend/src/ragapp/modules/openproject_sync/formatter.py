import re
from typing import Any


def _format_date_variants(date_str: str) -> str:
    """Produces readable date variants e.g. 2026-06-16 (Ngày 16/06/2026)

    so that both ISO and localized date searches match accurately.
    """
    if not date_str:
        return "N/A"
    match = re.search(r"(\d{4})-(\d{2})-(\d{2})", str(date_str))
    if match:
        y, m, d = match.groups()
        return f"{date_str} (Ngày {d}/{m}/{y})"
    return str(date_str)


class _SingleTableParser(re._parser.re.Match if False else object):  # type: ignore
    pass


from html.parser import HTMLParser
import html


class _HTMLTableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.in_cell = False
        self.current_row: list[str] = []
        self.current_cell: list[str] = []
        self.rows: list[list[str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "tr":
            self.current_row = []
        elif tag in ("th", "td"):
            self.in_cell = True
            self.current_cell = []

    def handle_endtag(self, tag: str) -> None:
        if tag in ("th", "td"):
            cell_text = "".join(self.current_cell).strip().replace("|", "-")
            cell_text = " ".join(cell_text.split())
            self.current_row.append(cell_text)
            self.in_cell = False
        elif tag == "tr":
            if self.current_row:
                self.rows.append(self.current_row)

    def handle_data(self, data: str) -> None:
        if self.in_cell:
            self.current_cell.append(data)


def clean_html_to_markdown(raw_html: str) -> str:
    """Converts HTML content (e.g. CKEditor tables, figures, spans) to clean Markdown."""
    if not raw_html or ("<" not in raw_html and "&" not in raw_html):
        return raw_html

    def _replace_table(match: re.Match[str]) -> str:
        parser = _HTMLTableParser()
        parser.feed(match.group(0))
        rows = parser.rows
        if not rows:
            return ""
        num_cols = max(len(r) for r in rows)
        if num_cols == 0:
            return ""
        norm_rows = [r + [""] * (num_cols - len(r)) for r in rows]
        md_lines = []
        header = norm_rows[0]
        md_lines.append("| " + " | ".join(header) + " |")
        md_lines.append("| " + " | ".join(["---"] * num_cols) + " |")
        for row in norm_rows[1:]:
            md_lines.append("| " + " | ".join(row) + " |")
        return "\n\n" + "\n".join(md_lines) + "\n\n"

    text = re.sub(r"<table[\s\S]*?</table>", _replace_table, raw_html, flags=re.IGNORECASE)
    text = re.sub(r"</?figure[^>]*>", "", text, flags=re.IGNORECASE)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"</p>", "\n\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<p[^>]*>", "", text, flags=re.IGNORECASE)
    text = re.sub(r"<strong[^>]*>(.*?)</strong>", r"**\1**", text, flags=re.IGNORECASE)
    text = re.sub(r"<em[^>]*>(.*?)</em>", r"*\1*", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def format_work_package_to_markdown(
    work_package: dict[str, Any],
    comments: list[dict[str, Any]] | None = None,
) -> str:
    """Formats an OpenProject Work Package dictionary into a Markdown document

    optimized for both BM25 keyword matching and Dense Vector embeddings.
    """
    wp_id = work_package.get("id", "N/A")
    subject = work_package.get("subject", "Untitled Work Package")
    wp_type = work_package.get("type", "Task")
    status = work_package.get("status", "New")
    priority = work_package.get("priority", "Normal")
    assignee = work_package.get("assignee", "Unassigned")
    author = work_package.get("author", "System")
    created_at = work_package.get("created_at", "")
    updated_at = work_package.get("updated_at", "")
    raw_desc = work_package.get("description", "").strip()
    description = clean_html_to_markdown(raw_desc)

    lines = [
        f"# Ticket #{wp_id}: {subject}",
        f"**Type**: {wp_type} | **Status**: {status} | **Priority**: {priority}",
        f"**Author**: {author} | **Assignee**: {assignee}",
        f"**Created**: {_format_date_variants(created_at)} | **Updated**: {_format_date_variants(updated_at)}",
        "**Access Tag**: internal",
        "",
        "## Description",
        description if description else "*(No description provided)*",
        "",
    ]

    if comments:
        lines.append("## Activity & Comments")
        for idx, comment in enumerate(comments, start=1):
            c_author = comment.get("author", "Unknown")
            c_time = comment.get("created_at", "")
            c_raw = comment.get("text", "").strip()
            c_text = clean_html_to_markdown(c_raw)
            if c_text:
                lines.append(f"### Comment {idx} by {c_author} ({c_time})")
                lines.append(c_text)
                lines.append("")

    return "\n".join(lines)


def format_project_summary_to_markdown(
    work_packages: list[dict[str, Any]],
    project_identifier: str = "OpenProject",
) -> str:
    """Formats a collection of OpenProject Work Packages into a high-level

    Project Master Summary Document for Aggregate/Inventory RAG queries.
    """
    total_count = len(work_packages)
    type_counts: dict[str, int] = {}
    status_counts: dict[str, int] = {}

    for wp in work_packages:
        wp_type = str(wp.get("type", "Task"))
        wp_status = str(wp.get("status", "New"))
        type_counts[wp_type] = type_counts.get(wp_type, 0) + 1
        status_counts[wp_status] = status_counts.get(wp_status, 0) + 1

    lines = [
        f"# Project Master Summary: Báo Cáo Tổng Hợp Danh Sách Công Việc & Ticket Dự Án ({project_identifier})",
        f"**Total Work Packages / Tổng số Công việc & Tickets**: {total_count}",
        "**Access Tag**: internal",
        "",
        "## Summary Statistics / Thống Kê Tổng Quan",
        "### Breakdown by Type / Phân loại theo công việc",
    ]
    for t_name, count in sorted(type_counts.items()):
        lines.append(f"- **{t_name}**: {count}")

    lines.extend([
        "",
        "### Breakdown by Status / Phân loại theo trạng thái",
    ])
    for s_name, count in sorted(status_counts.items()):
        lines.append(f"- **{s_name}**: {count}")

    lines.extend([
        "",
        "## Complete Inventory List of All Work Packages / Danh Sách Toàn Bộ Công Việc & Bug",
        "| ID | Type (Loại) | Status (Trạng thái) | Priority (Ưu tiên) | Assignee (Người thực hiện) | Updated (Cập nhật) | Subject (Mô tả công việc) |",
        "|---|---|---|---|---|---|---|",
    ])

    for wp in work_packages:
        wp_id = wp.get("id", "N/A")
        subject = str(wp.get("subject", "Untitled")).replace("|", "-")
        wp_type = str(wp.get("type", "Task"))
        status = str(wp.get("status", "New"))
        priority = str(wp.get("priority", "Normal"))
        assignee = str(wp.get("assignee", "Unassigned"))
        updated_raw = str(wp.get("updated_at", "")).split("T")[0]
        updated_str = _format_date_variants(updated_raw) if updated_raw else "N/A"
        lines.append(f"| #{wp_id} | {wp_type} | {status} | {priority} | {assignee} | {updated_str} | {subject} |")

    return "\n".join(lines)


