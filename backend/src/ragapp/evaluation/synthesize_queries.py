"""Drafts an evaluation set from the ingested corpus (silver labels).

For a seeded random sample of chunks it asks an LLM for (a) an answerable question
with a short ground-truth answer whose evidence is that chunk, and (b) optionally a
plausible but UNANSWERABLE question on the same topic. Output rows carry
`label_source = "llm_silver"`: they MUST go through the two-annotator review in
`docs/EVAL_PROTOCOL.md` before being used as the gold test set. Use a different
(stronger) model than the one under test to limit self-preference bias.

Usage (from backend/, corpus ingested, RAGAPP_LLM_PROVIDER configured):
    python -m ragapp.evaluation.synthesize_queries --n 150 --unanswerable-ratio 0.25 \
        --seed 13 --out ../eval/datasets/queries_seed.jsonl
"""

import argparse
import asyncio
import json
import random
import re
from pathlib import Path

from ragapp.core.db import session_scope
from ragapp.modules.generation.factory import get_llm_provider
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.repository import ChunkRepository

_ANSWERABLE = (
    "Read the passage and write ONE natural question a colleague might ask whose answer is "
    "stated in the passage, plus a short ground-truth answer taken only from the passage. "
    "Write in the same language as the passage. Do not mention 'the passage'.\n"
    'Return JSON only: {{"question": "...", "ground_truth": "..."}}\n\nPASSAGE:\n{text}'
)
_UNANSWERABLE = (
    "Read the passage and write ONE plausible question on the same topic that the passage "
    "does NOT answer (a related detail that is absent). Same language as the passage.\n"
    'Return JSON only: {{"question": "..."}}\n\nPASSAGE:\n{text}'
)


def _parse_json(text: str) -> dict | None:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None


async def synthesize(n: int, unanswerable_ratio: float, seed: int, min_chars: int, out: Path) -> None:
    rng = random.Random(seed)
    provider = get_llm_provider()
    access = AccessFilter.from_tags(["public", "internal", "confidential"])
    async with session_scope() as session:
        hits = await ChunkRepository(session).fetch_allowed(access, limit=50_000)
    pool = [h for h in hits if len(h.chunk.text) >= min_chars]
    rng.shuffle(pool)
    rows: list[dict] = []
    for hit in pool:
        if len(rows) >= n:
            break
        unanswerable = rng.random() < unanswerable_ratio
        prompt = (_UNANSWERABLE if unanswerable else _ANSWERABLE).format(text=hit.chunk.text[:3000])
        data = _parse_json(await provider.complete(prompt))
        if not data or not data.get("question"):
            continue
        rows.append(
            {
                "query": data["question"].strip(),
                "access_tag": hit.chunk.access_tag,
                "answerable": not unanswerable,
                "ground_truth": None if unanswerable else data.get("ground_truth"),
                "relevant_passage_ids": [] if unanswerable else [str(hit.chunk.id)],
                "source_chunk_id": str(hit.chunk.id),
                "label_source": "llm_silver",
            }
        )
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    n_un = sum(not r["answerable"] for r in rows)
    print(f"wrote {len(rows)} silver rows ({n_un} unanswerable) to {out}; REVIEW before use")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--n", type=int, default=150)
    ap.add_argument("--unanswerable-ratio", type=float, default=0.25)
    ap.add_argument("--seed", type=int, default=13)
    ap.add_argument("--min-chars", type=int, default=300)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    asyncio.run(synthesize(args.n, args.unanswerable_ratio, args.seed, args.min_chars, args.out))


if __name__ == "__main__":
    main()
