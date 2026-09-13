"""Formatter service converting OpenProject Work Packages into structured Markdown documents."""

from typing import Any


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
    description = work_package.get("description", "").strip()

    lines = [
        f"# Ticket #{wp_id}: {subject}",
        f"**Type**: {wp_type} | **Status**: {status} | **Priority**: {priority}",
        f"**Author**: {author} | **Assignee**: {assignee}",
        f"**Created**: {created_at} | **Updated**: {updated_at}",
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
            c_text = comment.get("text", "").strip()
            if c_text:
                lines.append(f"### Comment {idx} by {c_author} ({c_time})")
                lines.append(c_text)
                lines.append("")

    return "\n".join(lines)
