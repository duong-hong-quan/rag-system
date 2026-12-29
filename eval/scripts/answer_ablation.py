"""Answer-level ablation on the held-out set (post-defence supplementary analysis).

Not part of the original held-out run and not used to select any setting. Retrieval and
generation are separated so that arms can share work:

  passages  build the passage list of every arm that needs no re-ranking on the GPU.
            The re-ranked arms reuse the ranked passages recorded in the run of 2026-12-06.
  gpu       re-rank for the no-rewrite arm (the only new re-ranking) and time the re-ranker.
  generate  ask the configured LLM; each arm is one sequential client, arms run in parallel.

The guardrail is off (every question is answered) so all arms are scored on the same
questions. Raw output holds corpus text: keep --dir inside the git-ignored eval/reports/.

Run from backend/ with RAGAPP_DATABASE_URL pointing at the evaluated index.
"""

import argparse
import asyncio
import json
import time
from pathlib import Path

import ragapp.evaluation  # noqa: F401  (registers ORM mappers)
from ragapp.core.config import get_settings
from ragapp.core.db import session_scope
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.modules.citations import normalize_answer_markers
from ragapp.modules.generation.gemini_provider import GeminiProvider
from ragapp.modules.generation.prompt_builder import build_prompt
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.dense_retriever import DenseRetriever
from ragapp.modules.retrieval.hybrid_retriever import HybridRetriever
from ragapp.modules.retrieval.lexical_factory import build_lexical_retriever
from ragapp.reranking.cross_encoder_reranker import CrossEncoderReranker
from ragapp.rewriting.prompt_rewriter import PromptRewriter

ACCESS = AccessFilter.from_tags(["public", "internal", "confidential"])
N_CHUNKS = 134
# Arms also asked the 16 unanswerable questions (refusal behaviour without the guardrail).
WITH_UNANSWERABLE = {"full_k15", "no_rerank", "naive", "long_context"}


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]


def previous_user_turn(row: dict) -> str:
    turns = [t["content"] for t in row.get("history") or [] if t.get("role") == "user"]
    return turns[-1] if turns else ""


def dump(p: ScoredPassage) -> dict:
    return {"id": p.passage_id, "text": p.text, "metadata": p.metadata or {}}


def load(d: dict) -> ScoredPassage:
    return ScoredPassage(passage_id=d["id"], document_id="", text=d["text"], score=0.0,
                         access_tag="internal", metadata=d["metadata"])


def build_hybrid(session, dense):
    s = get_settings()
    return HybridRetriever(build_lexical_retriever(session, s.hybrid_lexical), dense, rrf_k=s.rrf_k,
                           bm25_weight=s.hybrid_bm25_weight, dense_weight=s.hybrid_dense_weight)


async def cmd_passages(args) -> None:
    rows, recorded = read_jsonl(args.dataset), read_jsonl(args.recorded)
    rewriter, out = PromptRewriter(), []
    async with session_scope() as session:
        dense = DenseRetriever(session, get_embedder())
        hybrid = build_hybrid(session, dense)
        everything = await dense.search("OPEN EX", ACCESS, N_CHUNKS)
        assert len({p.passage_id for p in everything}) == N_CHUNKS, len(everything)
        by_text = {p.text: p for p in everything}
        corpus = sorted(everything, key=lambda p: (str((p.metadata or {}).get("filename")), p.passage_id))
        for i, (row, rec) in enumerate(zip(rows, recorded, strict=True), start=1):
            assert row["query"] == rec["query"]
            text = f"{previous_user_turn(row)} {row['query']}".strip()  # follow-up step, as deployed
            t0 = time.perf_counter()
            fused = await hybrid.search(await rewriter.rewrite(text), ACCESS, 50)
            t1 = time.perf_counter()
            naive = await dense.search(text, ACCESS, 15)
            t2 = time.perf_counter()
            single = await hybrid.search(await rewriter.rewrite(row["query"]), ACCESS, 50)
            # A question declined on 2026-12-06 has contexts recorded as well.
            full = [by_text[t] for t in rec["contexts"]]
            out.append({
                "row": i, "query": row["query"], "previous": previous_user_turn(row),
                "qtype": row["qtype"], "answerable": row["answerable"], "reference": row.get("ground_truth"),
                "gold": row.get("relevant_passage_ids") or [], "confidence": rec["confidence"],
                "recorded_timings_ms": rec["stage_timings_ms"],
                "hybrid_ms": (t1 - t0) * 1000, "dense_ms": (t2 - t1) * 1000,
                "fused50_current_question": [p.passage_id for p in single],
                "arms": {"full_k15": [dump(p) for p in full], "full_k8": [dump(p) for p in full[:8]],
                         "full_k5": [dump(p) for p in full[:5]], "no_rerank": [dump(p) for p in fused[:15]],
                         "naive": [dump(p) for p in naive]},
            })
    (args.dir / "passages.json").write_text(
        json.dumps({"rows": out, "corpus": [dump(p) for p in corpus]}, ensure_ascii=False), encoding="utf-8")
    print("rows", len(out), "same top-15 set, re-ranked vs not:",
          sum({p["id"] for p in r["arms"]["full_k15"]} == {p["id"] for p in r["arms"]["no_rerank"]} for r in out))


async def cmd_gpu(args) -> None:
    s, rows, out = get_settings(), read_jsonl(args.dataset), []
    async with session_scope() as session:
        hybrid = build_hybrid(session, DenseRetriever(session, get_embedder()))
        rr = CrossEncoderReranker(s.cross_encoder_model, max_candidates=s.rerank_candidates,
                                  max_length=s.cross_encoder_max_length)
        rr10 = CrossEncoderReranker(s.cross_encoder_model, max_candidates=10, max_length=s.cross_encoder_max_length)
        await rr.rerank("warm up", await hybrid.search("warm up", ACCESS, 20), 5)
        timing: dict[str, list[float]] = {"candidates_20": [], "candidates_10": []}
        for i, row in enumerate(rows, start=1):
            if not row["answerable"]:
                continue
            text = f"{previous_user_turn(row)} {row['query']}".strip()
            cands = await hybrid.search(text, ACCESS, 50)
            t0 = time.perf_counter()
            ranked = await rr.rerank(text, cands, 15)
            timing["candidates_20"].append(time.perf_counter() - t0)
            if len(timing["candidates_10"]) < 15:
                t0 = time.perf_counter()
                await rr10.rerank(text, cands, 15)
                timing["candidates_10"].append(time.perf_counter() - t0)
            entry = {"row": i, "no_rewrite": [dump(p) for p in ranked]}
            if row["qtype"] not in ("lookup", "aggregate", "date"):  # recorded contexts are the follow-up pass
                cur = await hybrid.search(await PromptRewriter().rewrite(row["query"]), ACCESS, 50)
                entry["reranked_current_question"] = [p.passage_id for p in await rr.rerank(row["query"], cur, 50)]
            out.append(entry)
            print(i, flush=True)
    (args.dir / "gpu.json").write_text(json.dumps({"rows": out, "timing_s": timing}, ensure_ascii=False),
                                       encoding="utf-8")


async def cmd_generate(args) -> None:
    data = json.loads((args.dir / "passages.json").read_text(encoding="utf-8"))
    rows, corpus = data["rows"], data["corpus"]
    if "no_rewrite" in args.arms:
        extra = {r["row"]: r["no_rewrite"] for r in json.loads((args.dir / "gpu.json").read_text())["rows"]}
        for r in rows:
            if r["row"] in extra:
                r["arms"]["no_rewrite"] = extra[r["row"]]

    async def arm_client(arm: str) -> None:
        path = args.dir / f"answers_{arm}.jsonl"
        done = {r["row"] for r in read_jsonl(path)} if path.exists() else set()
        provider = GeminiProvider()  # one per arm: last_error / last_model are per instance
        with path.open("a", encoding="utf-8") as f:
            for r in rows[: args.limit]:
                if r["row"] in done or not (r["answerable"] or arm in WITH_UNANSWERABLE):
                    continue
                passages = [load(p) for p in (corpus if arm == "long_context" else r["arms"][arm])]
                # The whole corpus carries no hint of the topic, so this arm sees the previous turn.
                q = f"{r['previous']}\n{r['query']}".strip() if arm == "long_context" else r["query"]
                prompt = build_prompt(q, passages)
                t0 = time.perf_counter()
                text = await provider.complete(prompt)
                dt = time.perf_counter() - t0
                if provider.last_error:
                    print(f"STOP {arm} row {r['row']}: {provider.last_error}", flush=True)
                    return
                f.write(json.dumps({"row": r["row"], "arm": arm, "model": provider.last_model,
                                    "generation_s": round(dt, 3), "prompt_chars": len(prompt),
                                    "answer": normalize_answer_markers(text, len(passages))},
                                   ensure_ascii=False) + "\n")
                f.flush()
        print("done", arm, flush=True)

    await asyncio.gather(*(arm_client(a) for a in args.arms))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["passages", "gpu", "generate"])
    ap.add_argument("--dir", type=Path, required=True)
    ap.add_argument("--dataset", type=Path, default=Path("../eval/datasets/test_author_resolved.jsonl"))
    ap.add_argument("--recorded", type=Path, help="answers.jsonl of the run of 2026-12-06")
    ap.add_argument("--arms", nargs="+", default=["full_k15", "full_k8", "full_k5", "no_rerank", "naive", "long_context"])
    ap.add_argument("--limit", type=int, default=None)
    args = ap.parse_args()
    asyncio.run({"passages": cmd_passages, "gpu": cmd_gpu, "generate": cmd_generate}[args.command](args))


if __name__ == "__main__":
    main()
