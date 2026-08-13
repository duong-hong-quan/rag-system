#!/usr/bin/env python3
"""Regenerate the directory-tree section of docs/KNOWLEDGE_TREE.md from tracked files.

Invoked by .githooks/pre-commit; safe to run manually:
    python3 scripts/gen_knowledge_tree.py
"""
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DOC_PATH = REPO_ROOT / "docs" / "KNOWLEDGE_TREE.md"
START_MARKER = "<!-- TREE:START -->"
END_MARKER = "<!-- TREE:END -->"


def tracked_paths() -> list[str]:
    """Files that are tracked or would be added (i.e. not gitignored)."""
    out = subprocess.run(
        ["git", "ls-files", "-co", "--exclude-standard"],
        cwd=REPO_ROOT,
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return sorted(p for p in out.splitlines() if p)


def build_tree(paths: list[str]) -> dict:
    root: dict = {}
    for p in paths:
        node = root
        parts = p.split("/")
        for part in parts[:-1]:
            node = node.setdefault(part, {})
        node.setdefault("__files__", []).append(parts[-1])
    return root


def render(node: dict, prefix: str = "") -> list[str]:
    lines = []
    dirs = sorted(k for k in node if k != "__files__")
    files = sorted(node.get("__files__", []))
    entries = [(d, True) for d in dirs] + [(f, False) for f in files]
    for i, (name, is_dir) in enumerate(entries):
        last = i == len(entries) - 1
        connector = "└── " if last else "├── "
        lines.append(f"{prefix}{connector}{name}{'/' if is_dir else ''}")
        if is_dir:
            extension = "    " if last else "│   "
            lines.extend(render(node[name], prefix + extension))
    return lines


def main() -> int:
    paths = tracked_paths()
    tree_lines = ["."] + render(build_tree(paths))
    tree_block = "```\n" + "\n".join(tree_lines) + "\n```"

    text = DOC_PATH.read_text()
    if START_MARKER not in text or END_MARKER not in text:
        print(f"error: markers not found in {DOC_PATH}", file=sys.stderr)
        return 1

    before, rest = text.split(START_MARKER, 1)
    _, after = rest.split(END_MARKER, 1)
    new_text = f"{before}{START_MARKER}\n{tree_block}\n{END_MARKER}{after}"

    if new_text != text:
        DOC_PATH.write_text(new_text)
        print(f"updated {DOC_PATH.relative_to(REPO_ROOT)}")
    else:
        print("tree unchanged")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
