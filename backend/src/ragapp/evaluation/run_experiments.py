"""One-command experiment runner (proposal §evalmethod).

Retrieval arms (bm25 / dense / hybrid / hybrid+rerank) are scored on the
labelled set with Recall@k and MRR, with bootstrap CIs and a paired bootstrap
against the baseline arm. Optionally collects end-to-end answers for every
ablation arm to a JSONL file that feeds RAGAS and the human-eval sampler.

Usage (from backend/, Postgres reachable, corpus ingested):

    python -m ragapp.evaluation.run_experiments \\
        --dataset ../eval/datasets/queries.jsonl --k 5 \\
        --out ../eval/reports/retrieval_$(date +%F).json

    python -m ragapp.evaluation.run_experiments \\
        --dataset ../eval/datasets/queries.jsonl --answers-out ../eval/reports/answers.jsonl \\
        --ablations full_pipeline no_rerank no_rewrite bm25_only naive_rag
"""

import argparse
import asyncio
import json
import subprocess
import time
from pathlib import Path
from typing import Any

from ragapp.core.config import get_settings
from ragapp.core.db import session_scope
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.evaluation.ablations import ABLATIONS, build_ablation_pipeline
from ragapp.evaluation.harness import load_labelled_queries
from ragapp.evaluation.retrieval_metrics import LabelledQuery, recall_at_k, reciprocal_rank
from ragapp.evaluation.stats import bootstrap_ci, paired_bootstrap, percentile
from ragapp.modules.citations.verifier import LexicalSupportJudge, LLMSupportJudge, verify_answer
from ragapp.modules.generation.factory import get_llm_provider
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.bm25_retriever import BM25Retriever
from ragapp.modules.retrieval.dense_retriever import DenseRetriever
from ragapp.modules.retrieval.hybrid_retriever import HybridRetriever
from ragapp.modules.retrieval.lexical_bm25 import FullCorpusBM25Retriever
from ragapp.modules.retrieval.lexical_factory import build_lexical_retriever
from ragapp.reranking.cross_encoder_reranker import CrossEncoderReranker
from ragapp.reranking.identity_reranker import IdentityReranker
from ragapp.rewriting.prompt_rewriter import PromptRewriter

_BASELINE = "bm25"


def _git_hash() -> str:
    try:
        return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], text=True).strip()
    except Exception:
        return "unknown"


async def _score_arm(search, queries: list[LabelledQuery], k: int) -> dict[str, Any]:
    recalls: list[float] = []
    rrs: list[float] = []
    latencies: list[float] = []
    for lq in queries:
        t0 = time.perf_counter()
        retrieved = await search(lq.query)
        latencies.append((time.perf_counter() - t0) * 1000)
        recalls.append(recall_at_k(retrieved, lq.relevant_passage_ids, k))
        rrs.append(reciprocal_rank(retrieved, lq.relevant_passage_ids))
    return {"recall": recalls, "rr": rrs, "latency_ms": latencies}


async def run_retrieval(args, queries: list[LabelledQuery]) -> dict[str, Any]:
    settings = get_settings()
    access = AccessFilter.from_tags(args.access_tags)
    pool = max(args.k, settings.retrieval_top_k)
    rewriter = PromptRewriter()
    async with session_scope() as session:
        bm25 = BM25Retriever(session)
        dense = DenseRetriever(session, get_embedder())
        hybrid = HybridRetriever(
            build_lexical_retriever(session, settings.hybrid_lexical),
            dense,
            rrf_k=settings.rrf_k,
            bm25_weight=settings.hybrid_bm25_weight,
            dense_weight=settings.hybrid_dense_weight,
        )
        rerank = (
            CrossEncoderReranker(
                settings.cross_encoder_model,
                max_candidates=settings.rerank_candidates,
                max_length=settings.cross_encoder_max_length,
            )
            if args.rerank
            else IdentityReranker()
        )

        def plain(retriever):
            async def go(q: str):
                return await retriever.search(await rewriter.rewrite(q), access, pool)

            return go

        # Return the full pool (not just k) so MRR is computed over the same depth as other arms.
        async def hybrid_rerank(q: str):
            rq = await rewriter.rewrite(q)
            cands = await hybrid.search(rq, access, pool)
            return await rerank.rerank(rq, cands, pool)

        # Cross-encoder scores the raw question; retrieval still uses the rewritten one.
        async def hybrid_rerank_rawq(q: str):
            cands = await hybrid.search(await rewriter.rewrite(q), access, pool)
            return await rerank.rerank(q, cands, pool)

        arms = {
            "bm25_fts": plain(bm25),
            "bm25": plain(FullCorpusBM25Retriever(session, segment_vi=False)),
            "dense": plain(dense),
            "hybrid": plain(hybrid),
        }
        if args.segment_vi:
            arms["bm25_vi"] = plain(FullCorpusBM25Retriever(session, segment_vi=True))
        if args.rerank:
            arms["hybrid_rerank"] = hybrid_rerank
            arms["hybrid_rerank_rawq"] = hybrid_rerank_rawq
        raw = {name: await _score_arm(fn, queries, args.k) for name, fn in arms.items()}

    report: dict[str, Any] = {}
    base = raw[_BASELINE]
    for name, r in raw.items():
        entry: dict[str, Any] = {
            f"recall@{args.k}": bootstrap_ci(r["recall"], seed=args.seed).fmt(),
            "mrr": bootstrap_ci(r["rr"], seed=args.seed).fmt(),
            "latency_ms_p50": round(percentile(r["latency_ms"], 50), 1),
            "latency_ms_p95": round(percentile(r["latency_ms"], 95), 1),
        }
        if name != _BASELINE:
            d = paired_bootstrap(r["recall"], base["recall"], seed=args.seed)
            entry[f"recall@{args.k}_diff_vs_{_BASELINE}"] = {
                "mean_diff_pp": round(d.mean_diff * 100, 2),
                "ci": d.ci.fmt(),
                "p_value": round(d.p_value, 4),
            }
        report[name] = entry
    return report


async def collect_answers(args, rows: list[dict]) -> None:
    """Runs each ablation arm end-to-end and writes one JSONL row per (arm, query)."""
    settings = get_settings()
    access = AccessFilter.from_tags(args.access_tags)
    chosen = [a for a in ABLATIONS if a.name in args.ablations]
    out = Path(args.answers_out)
    out.parent.mkdir(parents=True, exist_ok=True)
    async with session_scope() as session:
        bm25 = build_lexical_retriever(session, settings.hybrid_lexical)
        dense = DenseRetriever(session, get_embedder())
        hybrid = HybridRetriever(
            bm25, dense, rrf_k=settings.rrf_k,
            bm25_weight=settings.hybrid_bm25_weight, dense_weight=settings.hybrid_dense_weight,
        )
        reranker = CrossEncoderReranker(
            settings.cross_encoder_model,
            max_candidates=settings.rerank_candidates,
            max_length=settings.cross_encoder_max_length,
        )
        provider = get_llm_provider()
        judge = (
            LexicalSupportJudge()
            if args.verify == "lexical"
            else LLMSupportJudge(provider)
            if args.verify == "llm"
            else None
        )
        done: set[tuple[str, str]] = set()
        if args.resume and out.exists():
            for line in out.read_text(encoding="utf-8").splitlines():
                if line.strip():
                    prev = json.loads(line)
                    done.add((prev["ablation"], prev["query"]))
        stop_reason: str | None = None
        with out.open("a" if args.resume else "w", encoding="utf-8") as f:
            for ab in chosen:
                if stop_reason:
                    break
                pipe = build_ablation_pipeline(
                    ab.name,
                    hybrid_retriever=hybrid,
                    bm25_retriever=bm25,
                    dense_retriever=dense,
                    reranker=reranker,
                    llm_provider=provider,
                    guardrail_tau=settings.guardrail_tau,
                    retrieval_top_k=settings.retrieval_top_k,
                    rerank_top_k=settings.rerank_top_k,
                )
                for row in rows:
                    if (ab.name, row["query"]) in done:
                        continue
                    res = await pipe.run(row["query"], access, row.get("history") or None)
                    provider_error = getattr(provider, "last_error", None)
                    if not res.abstained and provider_error:
                        # Never record a provider error message as an answer; resume later.
                        stop_reason = provider_error
                        break
                    verification = None
                    if judge is not None and not res.abstained:
                        evidence = {c.marker_index: c.snippet for c in res.citations}
                        verification = (await verify_answer(res.answer, evidence, judge)).summary()
                    f.write(
                        json.dumps(
                            {
                                "ablation": ab.name,
                                "query": row["query"],
                                "ground_truth": row.get("ground_truth"),
                                "answerable": row.get("answerable", True),
                                "answer": res.answer,
                                "abstained": res.abstained,
                                "confidence": res.confidence,
                                # Everything the generator saw (RAGAS); cited snippets kept apart.
                                "contexts": res.context_passages,
                                "cited_snippets": [
                                    c.snippet if hasattr(c, "snippet") else str(c) for c in res.citations
                                ],
                                "qtype": row.get("qtype"),
                                "stage_timings_ms": res.stage_timings_ms,
                                "generator_model": None
                                if res.abstained
                                else getattr(provider, "last_model", None) or settings.llm_model,
                                "verification": verification,
                            },
                            ensure_ascii=False,
                        )
                        + "\n"
                    )
                    f.flush()
    if stop_reason:
        print(f"stopped early (provider error, re-run with --resume): {stop_reason}")
    print(f"wrote answers for {[a.name for a in chosen]} to {out}")


def to_markdown(report: dict[str, Any]) -> str:
    lines = ["| arm | metrics |", "| --- | --- |"]
    for arm, entry in report.items():
        lines.append(f"| {arm} | `{json.dumps(entry, ensure_ascii=False)}` |")
    return "\n".join(lines)


async def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dataset", type=Path, required=True)
    ap.add_argument("--k", type=int, default=5)
    ap.add_argument("--seed", type=int, default=13)
    ap.add_argument("--rerank", action="store_true", help="include hybrid+cross-encoder arm")
    ap.add_argument("--segment-vi", action="store_true", help="add a Vietnamese-segmented BM25 arm (needs pyvi/underthesea)")
    ap.add_argument("--verify", choices=["off", "lexical", "llm"], default="off", help="citation verification per answer")
    ap.add_argument("--access-tags", nargs="*", default=["public", "internal", "confidential"])
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--answers-out", type=Path, default=None)
    ap.add_argument("--resume", action="store_true", help="append to --answers-out, skipping rows already written")
    ap.add_argument("--ablations", nargs="*", default=[a.name for a in ABLATIONS])
    args = ap.parse_args()

    queries = load_labelled_queries(args.dataset)
    meta = {"git": _git_hash(), "dataset": str(args.dataset), "n_queries": len(queries), "k": args.k, "seed": args.seed}
    report = await run_retrieval(args, queries)
    print(json.dumps(meta))
    print(to_markdown(report))
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps({"meta": meta, "results": report}, ensure_ascii=False, indent=2))
    if args.answers_out:
        rows = [json.loads(line) for line in args.dataset.read_text().splitlines() if line.strip()]
        await collect_answers(args, rows)


if __name__ == "__main__":
    asyncio.run(main())
