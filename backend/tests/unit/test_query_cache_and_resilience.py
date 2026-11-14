import uuid
from unittest.mock import AsyncMock

import pytest

from ragapp.generation.service import GroundedGenerationService
from ragapp.modules.ingestion.jobs import (
    MAX_TRACKED_JOBS,
    JobStage,
    JobStatus,
    cancel_job,
    create_job,
    get_job,
    is_job_cancelled,
    mark_done,
    mark_failed,
    update_job_progress,
)
from ragapp.modules.query_pipeline.cache import (
    QueryEmbeddingCache,
    TenantScopedQueryCache,
    invalidate_project_query_cache,
    query_result_cache,
    reset_all_query_caches,
)
from ragapp.modules.query_pipeline.pipeline import QueryPipeline
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.reranking.identity_reranker import IdentityReranker
from ragapp.rewriting.prompt_rewriter import PromptRewriter


class _CountingLLMProvider:
    def __init__(self) -> None:
        self.calls = 0

    async def complete(self, prompt: str, **opts: object) -> str:
        self.calls += 1
        return "According to policy POL-900, backups run every 6 hours [1]."

    async def stream(self, prompt: str, **opts: object):
        text = await self.complete(prompt, **opts)
        for part in text.split(" "):
            yield part + " "


def _make_passage(doc_id: str = "ver-1") -> ScoredPassage:
    return ScoredPassage(
        passage_id="chunk-1",
        document_id=doc_id,
        text="Policy POL-900 requires encrypted backups every 6 hours.",
        access_tag="internal",
        score=0.92,
        source_rank=1,
        source_retriever="hybrid",
        metadata={
            "document_id": "doc-logical-1",
            "title": "Backup_Policy.md",
            "original_filename": "Backup_Policy.md",
            "source_format": "md",
        },
    )


def test_query_embedding_cache_hit_miss_and_immutability():
    cache = QueryEmbeddingCache(max_entries=2, ttl_seconds=60.0)
    assert cache.get("sbert", "  Quy định   Bảo Mật ") is None
    assert cache.misses == 1

    cache.set("sbert", "quy định bảo mật", [0.1, 0.2, 0.3])
    hit = cache.get("sbert", "QUY ĐỊNH   BẢO MẬT")
    assert hit == [0.1, 0.2, 0.3]
    assert cache.hits == 1

    # Mutating returned list must not corrupt cached vector
    hit.append(0.99)
    assert cache.get("sbert", "quy định bảo mật") == [0.1, 0.2, 0.3]

    # LRU eviction when exceeding max_entries=2
    cache.set("sbert", "q2", [0.4, 0.5])
    cache.set("sbert", "q3", [0.6, 0.7])
    assert cache.get("sbert", "quy định bảo mật") is None
    assert cache.get("sbert", "q2") == [0.4, 0.5]
    assert cache.get("sbert", "q3") == [0.6, 0.7]


@pytest.mark.asyncio
async def test_pipeline_cache_hit_and_rbac_tenant_isolation():
    cache = TenantScopedQueryCache(max_entries=16, ttl_seconds=120.0)
    retriever = AsyncMock()
    retriever.search.return_value = [_make_passage()]
    llm = _CountingLLMProvider()
    pipeline = QueryPipeline(
        rewriter=PromptRewriter(),
        retriever=retriever,
        reranker=IdentityReranker(),
        generation=GroundedGenerationService(provider=llm, guardrail_tau=0.2),
        retrieval_top_k=10,
        rerank_top_k=5,
        cache=cache,
    )

    proj_a = uuid.uuid4()
    proj_b = uuid.uuid4()
    admin_filter = AccessFilter.from_tags(["public", "internal", "confidential"], project_id=proj_a)
    guest_filter = AccessFilter.from_tags(["public"], project_id=proj_a)
    other_proj_filter = AccessFilter.from_tags(
        ["public", "internal", "confidential"], project_id=proj_b
    )

    # 1. First call -> MISS
    res1 = await pipeline.run("What is POL-900 backup schedule?", admin_filter)
    assert res1.cache_hit is False
    assert retriever.search.call_count == 1
    assert llm.calls == 1
    assert len(res1.citations) == 1

    # 2. Second identical call (whitespace/case normalized) -> HIT (0 retriever/LLM calls)
    res2 = await pipeline.run("  what is   pol-900 backup schedule? ", admin_filter)
    assert res2.cache_hit is True
    assert retriever.search.call_count == 1
    assert llm.calls == 1
    assert res2.answer == res1.answer
    assert len(res2.citations) == 1

    # 3. Different RBAC tags in same project -> MUST MISS (no privilege escalation leak)
    res_guest = await pipeline.run("What is POL-900 backup schedule?", guest_filter)
    assert res_guest.cache_hit is False
    assert retriever.search.call_count == 2

    # 4. Different project with same RBAC tags -> MUST MISS (strict tenant isolation)
    res_proj_b = await pipeline.run("What is POL-900 backup schedule?", other_proj_filter)
    assert res_proj_b.cache_hit is False
    assert retriever.search.call_count == 3

    # 5. Bump epoch on Project A -> invalidates Project A, keeps Project B cached!
    cache.bump_project_epoch(proj_a)
    res_proj_b_hit = await pipeline.run("What is POL-900 backup schedule?", other_proj_filter)
    assert res_proj_b_hit.cache_hit is True
    assert retriever.search.call_count == 3

    res_proj_a_miss = await pipeline.run("What is POL-900 backup schedule?", admin_filter)
    assert res_proj_a_miss.cache_hit is False
    assert retriever.search.call_count == 4


@pytest.mark.asyncio
async def test_pipeline_stream_cache_hit_and_global_invalidation():
    reset_all_query_caches()
    retriever = AsyncMock()
    retriever.search.return_value = [_make_passage()]
    llm = _CountingLLMProvider()
    pipeline = QueryPipeline(
        rewriter=PromptRewriter(),
        retriever=retriever,
        reranker=IdentityReranker(),
        generation=GroundedGenerationService(provider=llm, guardrail_tau=0.2),
        retrieval_top_k=10,
        rerank_top_k=5,
        cache=query_result_cache,
    )

    proj_id = uuid.uuid4()
    af = AccessFilter.from_tags(["internal"], project_id=proj_id)

    events_miss = [ev async for ev in pipeline.run_stream("Explain POL-900", af)]
    done_miss = events_miss[-1]
    assert done_miss["type"] == "done"
    assert done_miss["cache_hit"] is False
    assert llm.calls == 1

    assert pipeline.has_cached_result("Explain POL-900", af) is True
    events_hit = [ev async for ev in pipeline.run_stream("Explain POL-900", af)]
    done_hit = events_hit[-1]
    assert done_hit["type"] == "done"
    assert done_hit["cache_hit"] is True
    assert llm.calls == 1

    invalidate_project_query_cache(proj_id)
    assert pipeline.has_cached_result("Explain POL-900", af) is False
    reset_all_query_caches()


def test_cancelled_job_cannot_be_overwritten_and_pruning_keeps_memory_bounded():
    job = create_job(project_id="proj-race", filename="race.pdf")
    assert cancel_job(job.job_id) is True
    assert is_job_cancelled(job.job_id) is True

    # Late worker callbacks must not overwrite CANCELLED status
    update_job_progress(job.job_id, 80, JobStage.EMBEDDING, "Still running...")
    mark_done(job.job_id, "doc-x", "ver-x", total_chunks=10)
    mark_failed(job.job_id, "Late error")

    final_state = get_job(job.job_id)
    assert final_state is not None
    assert final_state.status == JobStatus.CANCELLED
    assert final_state.stage == JobStage.CANCELLED

    # Create > MAX_TRACKED_JOBS terminal jobs to verify bounded eviction
    created_ids = []
    for idx in range(MAX_TRACKED_JOBS + 25):
        j = create_job(project_id="proj-prune", filename=f"doc-{idx}.md")
        mark_done(j.job_id, f"d-{idx}", f"v-{idx}", total_chunks=1)
        created_ids.append(j.job_id)

    # Latest jobs remain accessible while oldest overflow terminal jobs were pruned
    assert get_job(created_ids[-1]) is not None
    assert get_job(created_ids[0]) is None
