"""Citation-localisation benchmark on a Q&A spreadsheet.

Each Q&A row (e.g. sheet "Q&A", row 37: "Q-062 | <question> | <answer>") is a
labelled example whose gold citation is that exact row. The benchmark ingests
the workbook in memory with two chunking strategies and asks, for every
question, whether the retrieved/cited chunk points at the gold row:

* ``structure``: XlsxLayoutAnalyzer + StructureAwareChunker (persisted locators)
* ``legacy``:    flat markdown + FixedWindowChunker (locator re-derived from text,
                 i.e. the pre-v2 behaviour: sheet name only)

Metrics (per strategy, for each k):
* ``sheet_hit@k``  - a top-k chunk is on the gold sheet
* ``row_hit@k``    - a top-k chunk's locator range covers the gold row
* ``mrr_row``      - mean reciprocal rank of the first row hit
* ``range_precision`` - 1 / (rows spanned) of the first row-hitting chunk;
                        1.0 means the citation points at exactly one row

Queries are the question texts. Because the corpus contains them verbatim, the
default ``--query-mode noisy`` drops a fixed fraction of tokens (seeded) so the
benchmark measures localisation under imperfect lexical overlap rather than
string matching. Retrieval is BM25 (no external services needed).

Optionally ``--api`` evaluates the *live* pipeline (retrieval + LLM + citation
mapper) by calling ``POST /query`` and scoring the returned citations:
``answer_cites_gold`` (any citation covers the gold row) and
``citation_precision`` (share of citations that cover it).

Usage:
    python -m ragapp.evaluation.citation_eval --file "[OPEN EX MOS] Q&A.xlsx" \
        --sheet "Q&A" --question-col Question --k 1 3 5 --out report.json
"""

import argparse
import io
import json
import random
import re
import statistics
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import openpyxl
from rank_bm25 import BM25Okapi

from ragapp.modules.citations.formatter import resolve_locator
from ragapp.modules.citations.locator import SheetLocator
from ragapp.modules.ingestion.chunking.base import TextChunk
from ragapp.modules.ingestion.chunking.fixed_window import FixedWindowChunker
from ragapp.modules.ingestion.chunking.structure_aware import StructureAwareChunker
from ragapp.modules.ingestion.parsers.xlsx_layout import clean_cell_value
from ragapp.modules.ingestion.parsers.xlsx_parser import XlsxParser

_TOKEN_RE = re.compile(r"\w+", re.UNICODE)


@dataclass(frozen=True)
class GoldExample:
    example_id: str
    question: str
    sheet: str
    row: int


@dataclass
class StrategyReport:
    name: str
    chunks: int
    examples: int = 0
    sheet_hits: dict[int, int] = field(default_factory=dict)
    row_hits: dict[int, int] = field(default_factory=dict)
    reciprocal_ranks: list[float] = field(default_factory=list)
    range_precisions: list[float] = field(default_factory=list)

    def summary(self, ks: list[int]) -> dict[str, Any]:
        n = max(self.examples, 1)
        out: dict[str, Any] = {"strategy": self.name, "chunks": self.chunks, "examples": self.examples}
        for k in ks:
            out[f"sheet_hit@{k}"] = round(self.sheet_hits.get(k, 0) / n, 4)
            out[f"row_hit@{k}"] = round(self.row_hits.get(k, 0) / n, 4)
        out["mrr_row"] = round(sum(self.reciprocal_ranks) / n, 4)
        out["range_precision"] = (
            round(statistics.mean(self.range_precisions), 4) if self.range_precisions else 0.0
        )
        return out


def tokenize(text: str) -> list[str]:
    return [t.lower() for t in _TOKEN_RE.findall(text)]


def load_gold(file_bytes: bytes, sheet: str, question_col: str, id_col: str | None) -> list[GoldExample]:
    """Finds the header row containing `question_col` and returns one example
    per non-empty question below it (gold = that Excel row)."""
    wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
    if sheet not in wb.sheetnames:
        raise SystemExit(f"Sheet {sheet!r} not found. Available: {wb.sheetnames}")
    ws = wb[sheet]
    header_row, q_col, i_col = None, None, None
    for row in ws.iter_rows(min_row=1, max_row=15):
        for cell in row:
            label = clean_cell_value(cell.value).lower()
            if label == question_col.lower():
                header_row, q_col = cell.row, cell.column
            if id_col and label == id_col.lower():
                i_col = cell.column
        if header_row:
            break
    if header_row is None or q_col is None:
        raise SystemExit(f"Column {question_col!r} not found in the first 15 rows of {sheet!r}")
    i_col = i_col or 1

    examples: list[GoldExample] = []
    for r in range(header_row + 1, ws.max_row + 1):
        question = clean_cell_value(ws.cell(r, q_col).value)
        if len(question) < 8:
            continue
        ex_id = clean_cell_value(ws.cell(r, i_col).value) or f"row-{r}"
        examples.append(GoldExample(example_id=ex_id, question=question, sheet=sheet, row=r))
    return examples


def build_chunks(file_bytes: bytes, strategy: str) -> list[TextChunk]:
    parsed = XlsxParser().parse(file_bytes)
    if strategy == "structure":
        return StructureAwareChunker().chunk_blocks(parsed.blocks)
    if strategy == "legacy":
        return FixedWindowChunker().chunk(parsed.text)
    raise ValueError(strategy)


def make_query(question: str, mode: str, drop: float, rng: random.Random) -> str:
    if mode == "exact":
        return question
    tokens = question.split()
    kept = [t for t in tokens if rng.random() >= drop]
    return " ".join(kept or tokens[:1])


def _chunk_location(chunk: TextChunk) -> tuple[str | None, int | None, int | None]:
    locator, _legacy = resolve_locator(chunk.metadata, chunk.text)
    if isinstance(locator, SheetLocator):
        return locator.sheet, locator.row_start, locator.row_end
    return None, None, None


def evaluate_strategy(
    name: str,
    chunks: list[TextChunk],
    examples: list[GoldExample],
    ks: list[int],
    query_mode: str,
    drop: float,
    seed: int,
) -> StrategyReport:
    report = StrategyReport(name=name, chunks=len(chunks))
    locations = [_chunk_location(c) for c in chunks]
    bm25 = BM25Okapi([tokenize(c.text) or ["_"] for c in chunks])
    rng = random.Random(seed)
    max_k = max(ks)

    for ex in examples:
        query = make_query(ex.question, query_mode, drop, rng)
        scores = bm25.get_scores(tokenize(query))
        ranked = sorted(range(len(chunks)), key=lambda i: scores[i], reverse=True)[:max_k]
        report.examples += 1

        first_row_rank: int | None = None
        first_sheet_rank: int | None = None
        for rank, idx in enumerate(ranked, start=1):
            sheet, r0, r1 = locations[idx]
            if sheet == ex.sheet:
                first_sheet_rank = first_sheet_rank or rank
                if r0 is not None and r1 is not None and r0 <= ex.row <= r1:
                    first_row_rank = rank
                    report.range_precisions.append(1.0 / (r1 - r0 + 1))
                    break
        for k in ks:
            if first_sheet_rank and first_sheet_rank <= k:
                report.sheet_hits[k] = report.sheet_hits.get(k, 0) + 1
            if first_row_rank and first_row_rank <= k:
                report.row_hits[k] = report.row_hits.get(k, 0) + 1
        report.reciprocal_ranks.append(1.0 / first_row_rank if first_row_rank else 0.0)
    return report


def evaluate_api(
    examples: list[GoldExample], base_url: str, token: str | None, project_id: str | None, limit: int
) -> dict[str, Any]:
    """Scores citations returned by the live `/query` endpoint."""
    import httpx

    headers = {"Authorization": f"Bearer {token}"} if token else {}
    cites_gold = 0
    precisions: list[float] = []
    abstained = 0
    evaluated = 0
    with httpx.Client(base_url=base_url, headers=headers, timeout=120) as client:
        for ex in examples[:limit]:
            resp = client.post("/query", json={"query": ex.question, "project_id": project_id})
            resp.raise_for_status()
            body = resp.json()
            evaluated += 1
            if body.get("abstained"):
                abstained += 1
                continue
            hits = 0
            citations = body.get("citations") or []
            for c in citations:
                loc = c.get("locator") or {}
                if (
                    loc.get("kind") == "sheet"
                    and loc.get("sheet") == ex.sheet
                    and (loc.get("row_start") or 0) <= ex.row <= (loc.get("row_end") or -1)
                ):
                    hits += 1
            cites_gold += 1 if hits else 0
            precisions.append(hits / len(citations) if citations else 0.0)
    n = max(evaluated, 1)
    return {
        "strategy": "live_api",
        "examples": evaluated,
        "answer_cites_gold": round(cites_gold / n, 4),
        "citation_precision": round(statistics.mean(precisions), 4) if precisions else 0.0,
        "abstention_rate": round(abstained / n, 4),
    }


def to_markdown(rows: list[dict[str, Any]]) -> str:
    keys = list(rows[0].keys())
    for row in rows[1:]:
        keys.extend(k for k in row if k not in keys)
    lines = ["| " + " | ".join(keys) + " |", "| " + " | ".join("---" for _ in keys) + " |"]
    lines.extend("| " + " | ".join(str(r.get(k, "")) for k in keys) + " |" for r in rows)
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--file", required=True, type=Path)
    ap.add_argument("--sheet", default="Q&A")
    ap.add_argument("--question-col", default="Question")
    ap.add_argument("--id-col", default=None)
    ap.add_argument("--k", type=int, nargs="+", default=[1, 3, 5])
    ap.add_argument("--strategies", nargs="+", default=["structure", "legacy"])
    ap.add_argument("--query-mode", choices=["exact", "noisy"], default="noisy")
    ap.add_argument("--drop", type=float, default=0.4, help="token dropout for noisy queries")
    ap.add_argument("--seed", type=int, default=13)
    ap.add_argument("--limit", type=int, default=0, help="max examples (0 = all)")
    ap.add_argument("--out", type=Path, default=None, help="write JSON report here")
    ap.add_argument("--api", default=None, help="base URL of a running backend, e.g. http://localhost:8000")
    ap.add_argument("--token", default=None)
    ap.add_argument("--project-id", default=None)
    args = ap.parse_args(argv)

    data = args.file.read_bytes()
    examples = load_gold(data, args.sheet, args.question_col, args.id_col)
    if args.limit:
        examples = examples[: args.limit]
    if not examples:
        print("No labelled examples found.", file=sys.stderr)
        return 1

    rows: list[dict[str, Any]] = []
    for strategy in args.strategies:
        chunks = build_chunks(data, strategy)
        report = evaluate_strategy(
            strategy, chunks, examples, sorted(args.k), args.query_mode, args.drop, args.seed
        )
        rows.append(report.summary(sorted(args.k)))
    if args.api:
        rows.append(evaluate_api(examples, args.api, args.token, args.project_id, args.limit or 50))

    print(f"# Citation benchmark: {args.file.name} / sheet {args.sheet!r}")
    print(f"examples={len(examples)} query_mode={args.query_mode} drop={args.drop} seed={args.seed}\n")
    print(to_markdown(rows))
    if args.out:
        args.out.write_text(
            json.dumps(
                {
                    "file": args.file.name,
                    "sheet": args.sheet,
                    "query_mode": args.query_mode,
                    "drop": args.drop,
                    "seed": args.seed,
                    "results": rows,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
