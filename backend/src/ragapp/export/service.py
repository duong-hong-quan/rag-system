"""Exports an answer + its citations to Markdown or JSON (proposal §components:
web UI lets a user "export the answer with citations to Markdown/JSON")."""

import json
from typing import Literal

from ragapp.generation.citation_mapper import Citation

ExportFormat = Literal["markdown", "json"]


def export_answer(query: str, answer: str, citations: list[Citation], fmt: ExportFormat) -> str:
    if fmt == "json":
        return json.dumps(
            {
                "query": query,
                "answer": answer,
                "citations": [c.__dict__ for c in citations],
            },
            indent=2,
        )

    lines = [f"# Query\n{query}\n", f"# Answer\n{answer}\n", "# Citations"]
    lines += [f"[{c.marker_index}] {c.snippet} (doc: {c.document_id})" for c in citations]
    return "\n".join(lines)
