"""Self-contained FastAPI Live E2E server for automated Playwright verification.

Runs real FastAPI HTTP/SSE endpoints backed by the real ingestion parsers,
structure-aware chunkers, 384-dim L2-normalized vector + lexical hybrid RRF
retrieval, guardrail + grounded citation mapping, job queue lifecycle, local
object storage, and multi-layer caches (`query_embedding_cache` +
`query_result_cache` with `project_epoch` invalidation).

Can be launched directly via:
    ./backend/.venv/bin/python -m ragapp.testing.live_e2e_server --port 8008
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import math
import mimetypes
import re
import urllib.parse
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Annotated, Any

import uvicorn
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Cookie,
    FastAPI,
    Form,
    Header,
    HTTPException,
    Query,
    Response,
    UploadFile,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from ragapp.generation.service import GroundedGenerationService
from ragapp.modules.auth.schemas import (
    AuthConfigResponse,
    AuthResponse,
    LocalLoginRequest,
    UserProfile,
)
from ragapp.modules.citations.sheet_grid import SheetGridOut, build_sheet_grid, workbook_cache
from ragapp.modules.generation.stub_provider import StubLLMProvider
from ragapp.modules.identity_project.schemas import (
    AccessTagOut,
    DocumentSummaryOut,
    ProjectCreateRequest,
    ProjectMemberOut,
    ProjectOut,
    ProjectPermissionsOut,
    ProjectStatsOut,
)
from ragapp.modules.ingestion.chunking.fixed_window import FixedWindowChunker
from ragapp.modules.ingestion.chunking.structure_aware import (
    StructureAwareChunker,
    attach_text_locators,
)
from ragapp.modules.ingestion.jobs import (
    JobCancelledError,
    JobStage,
    cancel_job,
    create_job,
    get_job,
    is_job_cancelled,
    list_jobs,
    mark_done,
    mark_failed,
    mark_running,
    update_job_progress,
)
from ragapp.modules.ingestion.metadata.access_tags import validate_access_tag
from ragapp.modules.ingestion.metadata.extractor import extract_metadata
from ragapp.modules.ingestion.parsers.registry import detect_format, get_parser
from ragapp.modules.ingestion.schemas import (
    DocumentVersionOut,
    FileDisposition,
    FileUrlOut,
    IngestAcceptedResponse,
    IngestJobListResponse,
    IngestJobStatusResponse,
)
from ragapp.modules.query_pipeline.cache import (
    invalidate_project_query_cache,
    query_embedding_cache,
    query_result_cache,
    reset_all_query_caches,
)
from ragapp.modules.query_pipeline.pipeline import QueryPipeline
from ragapp.modules.query_pipeline.schemas import CitationOut, QueryRequest, QueryResponse
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.fusion import reciprocal_rank_fusion
from ragapp.reranking.identity_reranker import IdentityReranker
from ragapp.rewriting.prompt_rewriter import PromptRewriter

EMBED_DIM = 384
_WORD_RE = re.compile(r"[\w\-]+", re.UNICODE)


class DeterministicHashEmbedder:
    """Offline 384-dim L2-normalized semantic token + trigram embedder with cache support."""

    model_name = "deterministic-hash-384"

    def _encode_one(self, text: str) -> list[float]:
        vec = [0.0] * EMBED_DIM
        tokens = [t.casefold() for t in _WORD_RE.findall(text) if len(t) >= 2]
        features: list[tuple[str, float]] = []
        for tok in tokens:
            features.append((f"w:{tok}", 2.5))
            if len(tok) >= 4:
                for idx in range(len(tok) - 2):
                    features.append((f"g:{tok[idx : idx + 3]}", 0.6))
        for feat, weight in features:
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            bucket = int.from_bytes(digest[:4], "little") % EMBED_DIM
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            vec[bucket] += sign * weight

        norm = math.sqrt(sum(v * v for v in vec))
        if norm > 0:
            return [v / norm for v in vec]
        return vec

    def embed_query(self, text: str) -> list[float]:
        cached = query_embedding_cache.get(self.model_name, text)
        if cached is not None:
            return cached
        vec = self._encode_one(text)
        query_embedding_cache.set(self.model_name, text, vec)
        return vec

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._encode_one(t) for t in texts]


class E2ELLMProvider(StubLLMProvider):
    """Deterministic grounded LLM provider with optional slow-stream trigger for abort tests."""

    async def stream(self, prompt: str, **opts: object) -> AsyncIterator[str]:
        response_text = await self.complete(prompt, **opts)
        is_slow = "__slow_stream__" in prompt.casefold()
        words = response_text.split(" ")
        for idx, word in enumerate(words):
            if is_slow:
                await asyncio.sleep(0.18)
            suffix = " " if idx < len(words) - 1 else ""
            yield f"{word}{suffix}"


@dataclass
class _StoredDocument:
    id: str
    project_id: str
    title: str
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class _StoredVersion:
    id: str
    document_id: str
    project_id: str
    version_number: int
    source_format: str
    content_hash: str
    access_tag: str
    storage_key: str
    original_filename: str
    size_bytes: int
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class _StoredChunk:
    id: str
    document_id: str
    version_id: str
    project_id: str
    chunk_index: int
    text: str
    access_tag: str
    embedding: list[float]
    metadata: dict[str, Any]


@dataclass
class _StoredMessage:
    id: str
    conversation_id: str
    role: str
    content: str
    citations: list[dict[str, Any]] = field(default_factory=list)
    abstained: bool = False
    confidence: float = 0.0
    stage_timings_ms: dict[str, float] = field(default_factory=dict)
    created_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())


@dataclass
class _StoredConversation:
    id: str
    project_id: str | None
    user_id: str
    title: str
    created_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    updated_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    messages: list[_StoredMessage] = field(default_factory=list)


class _InMemoryState:
    def __init__(self) -> None:
        self.embedder = DeterministicHashEmbedder()
        self.default_project_id = "11111111-1111-4111-8111-111111111111"
        self.secondary_project_id = "22222222-2222-4222-8222-222222222222"
        self.projects: dict[str, ProjectOut] = {}
        self.documents: dict[str, _StoredDocument] = {}
        self.versions: dict[str, _StoredVersion] = {}
        self.chunks: list[_StoredChunk] = []
        self.objects: dict[str, tuple[bytes, str]] = {}
        self.object_fetches: dict[str, int] = {}
        self.conversations: dict[str, _StoredConversation] = {}
        self.notifications: list[dict[str, Any]] = []
        self.reset()

    def reset(self) -> None:
        now = datetime.now(UTC)
        self.projects = {
            self.default_project_id: ProjectOut(
                id=self.default_project_id,
                name="TGL E2E Knowledge Hub",
                description="Primary isolated workspace for full-stack E2E RAG verification.",
                created_by_email="superadmin@tgl-sol.com",
                created_at=now,
            ),
            self.secondary_project_id: ProjectOut(
                id=self.secondary_project_id,
                name="HR Secondary Vault",
                description="Secondary tenant workspace to verify strict project isolation.",
                created_by_email="superadmin@tgl-sol.com",
                created_at=now,
            ),
        }
        self.documents.clear()
        self.versions.clear()
        self.chunks.clear()
        self.objects.clear()
        self.object_fetches.clear()
        self.conversations.clear()
        self.notifications.clear()
        reset_all_query_caches()


STATE = _InMemoryState()


class _InMemoryHybridRetriever:
    """Executes permission-aware Cosine Dense + Lexical BM25 + RRF over `_StoredChunk`."""

    def __init__(self, state: _InMemoryState) -> None:
        self._state = state

    def _allowed_chunks(self, access_filter: AccessFilter) -> list[_StoredChunk]:
        if not access_filter.allowed_tags:
            return []
        target_proj = str(access_filter.project_id) if access_filter.project_id else None
        allowed_set = set(access_filter.allowed_tags)
        results: list[_StoredChunk] = []
        for ch in self._state.chunks:
            if ch.access_tag not in allowed_set:
                continue
            if target_proj and ch.project_id != target_proj:
                continue
            results.append(ch)
        return results

    def _to_passage(
        self, chunk: _StoredChunk, score: float, rank: int, retriever_name: str
    ) -> ScoredPassage:
        doc = self._state.documents.get(chunk.document_id)
        ver = self._state.versions.get(chunk.version_id)
        doc_title = doc.title if doc else "Document"
        orig_file = ver.original_filename if ver else "document.md"
        src_fmt = ver.source_format if ver else "md"
        meta = dict(chunk.metadata)
        meta.setdefault("logical_document_id", chunk.document_id)
        meta.setdefault("document_id", chunk.document_id)
        meta.setdefault("document_title", doc_title)
        meta.setdefault("title", doc_title)
        meta.setdefault("file_name", orig_file)
        meta.setdefault("original_filename", orig_file)
        meta.setdefault("source_format", src_fmt)
        return ScoredPassage(
            passage_id=chunk.id,
            document_id=chunk.version_id,
            text=chunk.text,
            score=max(0.0, min(1.0, score)),
            access_tag=chunk.access_tag,
            metadata=meta,
            source_rank=rank,
            source_retriever=retriever_name,
        )

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        pool = self._allowed_chunks(access_filter)
        if not pool:
            return []

        q_vec = await asyncio.to_thread(self._state.embedder.embed_query, query)
        dense_scored: list[tuple[float, _StoredChunk]] = []
        for ch in pool:
            sim = sum(a * b for a, b in zip(q_vec, ch.embedding, strict=False))
            if sim > 0.08:
                dense_scored.append((sim, ch))
        dense_scored.sort(key=lambda item: item[0], reverse=True)
        dense_passages = [
            self._to_passage(ch, sim, idx, "dense")
            for idx, (sim, ch) in enumerate(dense_scored[: max(top_k * 2, 20)], start=1)
        ]

        q_terms = {t.casefold() for t in _WORD_RE.findall(query) if len(t) >= 2}
        bm25_scored: list[tuple[float, _StoredChunk]] = []
        if q_terms:
            for ch in pool:
                c_terms = {t.casefold() for t in _WORD_RE.findall(ch.text) if len(t) >= 2}
                overlap = len(q_terms & c_terms)
                if overlap > 0:
                    lexical_score = overlap / max(1, min(len(q_terms), 6))
                    bm25_scored.append((min(1.0, lexical_score), ch))
            bm25_scored.sort(key=lambda item: item[0], reverse=True)
        bm25_passages = [
            self._to_passage(ch, sc, idx, "bm25")
            for idx, (sc, ch) in enumerate(bm25_scored[: max(top_k * 2, 20)], start=1)
        ]

        if not dense_passages and not bm25_passages:
            return []

        fused = reciprocal_rank_fusion([bm25_passages, dense_passages], k=60)
        # Preserve top semantic similarity score so guardrail confidence reflects true match strength
        best_sim_by_id = {ch.id: sim for sim, ch in dense_scored}
        calibrated: list[ScoredPassage] = []
        for p in fused[:top_k]:
            raw_sim = best_sim_by_id.get(p.passage_id, p.score)
            calibrated.append(
                ScoredPassage(
                    passage_id=p.passage_id,
                    document_id=p.document_id,
                    text=p.text,
                    score=max(raw_sim, p.score),
                    access_tag=p.access_tag,
                    metadata=p.metadata,
                    source_rank=p.source_rank,
                    source_retriever=p.source_retriever,
                )
            )
        return calibrated


def _build_e2e_pipeline() -> QueryPipeline:
    return QueryPipeline(
        rewriter=PromptRewriter(),
        retriever=_InMemoryHybridRetriever(STATE),
        reranker=IdentityReranker(),
        generation=GroundedGenerationService(provider=E2ELLMProvider(), guardrail_tau=0.22),
        retrieval_top_k=20,
        rerank_top_k=5,
        cache=query_result_cache,
    )


def _resolve_user(
    x_user_id: str | None,
    x_access_tags: str | None,
    session_cookie: str | None,
) -> tuple[UserProfile, list[str]]:
    uid = x_user_id or session_cookie or "u-e2e-admin"
    if uid == "restricted-viewer":
        profile = UserProfile(
            id="restricted-viewer",
            email="viewer@tgl-sol.com",
            name="Restricted Viewer",
            role="Viewer",
            department="External",
            domain="tgl-sol.com",
        )
        default_tags = ["public"]
    else:
        profile = UserProfile(
            id=uid,
            email="superadmin@tgl-sol.com",
            name="Lewis Nguyen",
            role="Super Admin",
            department="AI Engineering",
            domain="tgl-sol.com",
        )
        default_tags = ["public", "internal", "confidential"]

    if x_access_tags is not None and x_access_tags.strip():
        tags = [t.strip() for t in x_access_tags.split(",") if t.strip()]
    else:
        tags = default_tags
    return profile, tags


def create_e2e_app() -> FastAPI:
    app = FastAPI(title="TGL RAG Live E2E Harness")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-RAG-Cache"],
    )

    api = APIRouter()

    @api.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "mode": "live-e2e",
            "documents": len(STATE.documents),
            "chunks": len(STATE.chunks),
            "embedding_cache_hits": query_embedding_cache.hits,
            "query_cache_hits": query_result_cache.hits,
            "object_fetches": dict(STATE.object_fetches),
        }

    @api.post("/test/reset")
    async def reset_state() -> dict[str, str]:
        STATE.reset()
        return {"status": "reset"}

    # ---- Auth Endpoints ----
    @api.get("/auth/config", response_model=AuthConfigResponse)
    async def auth_config() -> AuthConfigResponse:
        return AuthConfigResponse(
            google_client_id=None,
            allowed_domains=["tgl-sol.com"],
        )

    @api.post("/auth/login", response_model=AuthResponse)
    async def auth_login(req: LocalLoginRequest, response: Response) -> AuthResponse:
        is_viewer = "viewer" in req.username.lower()
        uid = "restricted-viewer" if is_viewer else "u-e2e-admin"
        profile, _ = _resolve_user(uid, None, None)
        response.set_cookie("tgl_e2e_uid", uid, httponly=True, samesite="lax", path="/")
        return AuthResponse(access_token=f"e2e-jwt-{uid}", user=profile)

    @api.get("/auth/me", response_model=UserProfile)
    async def auth_me(
        x_user_id: Annotated[str | None, Header()] = None,
        tgl_e2e_uid: Annotated[str | None, Cookie()] = None,
    ) -> UserProfile:
        profile, _ = _resolve_user(x_user_id, None, tgl_e2e_uid)
        return profile

    @api.post("/auth/refresh", response_model=AuthResponse)
    async def auth_refresh(
        x_user_id: Annotated[str | None, Header()] = None,
        tgl_e2e_uid: Annotated[str | None, Cookie()] = None,
    ) -> AuthResponse:
        profile, _ = _resolve_user(x_user_id, None, tgl_e2e_uid)
        return AuthResponse(access_token=f"e2e-jwt-{profile.id}", user=profile)

    @api.post("/auth/logout")
    async def auth_logout(response: Response) -> dict[str, str]:
        response.delete_cookie("tgl_e2e_uid", path="/")
        return {"message": "Logged out"}

    # ---- Projects Endpoints ----
    @api.get("/projects", response_model=list[ProjectOut])
    async def list_projects() -> list[ProjectOut]:
        return list(STATE.projects.values())

    @api.post("/projects", response_model=ProjectOut, status_code=201)
    async def create_project(req: ProjectCreateRequest) -> ProjectOut:
        pid = str(uuid.uuid4())
        proj = ProjectOut(
            id=pid,
            name=req.name,
            description=req.description,
            created_by_email="superadmin@tgl-sol.com",
            created_at=datetime.now(UTC),
        )
        STATE.projects[pid] = proj
        return proj

    @api.get("/projects/documents/system-catalog")
    async def system_catalog() -> list[dict[str, Any]]:
        return []

    @api.get("/projects/stats/summary", response_model=ProjectStatsOut)
    async def global_stats() -> ProjectStatsOut:
        return ProjectStatsOut(
            project_id=None,
            total_documents=len(STATE.documents),
            total_chunks=len(STATE.chunks),
            total_members=2,
        )

    @api.get("/projects/{project_id}/stats", response_model=ProjectStatsOut)
    async def project_stats(project_id: str) -> ProjectStatsOut:
        docs_count = sum(1 for d in STATE.documents.values() if d.project_id == project_id)
        chunks_count = sum(1 for c in STATE.chunks if c.project_id == project_id)
        return ProjectStatsOut(
            project_id=project_id,
            total_documents=docs_count,
            total_chunks=chunks_count,
            total_members=2,
        )

    @api.get("/projects/{project_id}/my-permissions", response_model=ProjectPermissionsOut)
    async def my_permissions(
        project_id: str,
        x_user_id: Annotated[str | None, Header()] = None,
        tgl_e2e_uid: Annotated[str | None, Cookie()] = None,
    ) -> ProjectPermissionsOut:
        profile, _ = _resolve_user(x_user_id, None, tgl_e2e_uid)
        if profile.role == "Viewer":
            return ProjectPermissionsOut(
                project_id=project_id,
                role="viewer",
                actions=["project:read", "document:read", "rag:query"],
            )
        return ProjectPermissionsOut(
            project_id=project_id,
            role="project_manager",
            actions=["*"],
        )

    @api.get("/projects/{project_id}/members", response_model=list[ProjectMemberOut])
    async def project_members(project_id: str) -> list[ProjectMemberOut]:
        now = datetime.now(UTC)
        return [
            ProjectMemberOut(
                id="mem-admin-1",
                project_id=project_id,
                name="Lewis Nguyen",
                email="superadmin@tgl-sol.com",
                role="Project Lead",
                department="AI Engineering",
                tags=["public", "internal", "confidential"],
                status="active",
                created_at=now,
                last_active_at=now,
            )
        ]

    @api.get("/projects/{project_id}/tags", response_model=list[AccessTagOut])
    async def project_tags(project_id: str) -> list[AccessTagOut]:
        return [
            AccessTagOut(
                id="tag-public",
                project_id=project_id,
                name="public",
                description="Public documents",
                color="emerald",
            ),
            AccessTagOut(
                id="tag-internal",
                project_id=project_id,
                name="internal",
                description="Internal project documents",
                color="blue",
            ),
            AccessTagOut(
                id="tag-confidential",
                project_id=project_id,
                name="confidential",
                description="Executive confidential documents",
                color="rose",
            ),
        ]

    @api.get("/projects/{project_id}/documents", response_model=list[DocumentSummaryOut])
    async def list_project_docs(project_id: str) -> list[DocumentSummaryOut]:
        docs = [d for d in STATE.documents.values() if d.project_id == project_id]
        docs.sort(key=lambda d: d.created_at, reverse=True)
        summaries: list[DocumentSummaryOut] = []
        for doc in docs:
            vers = [v for v in STATE.versions.values() if v.document_id == doc.id]
            vers.sort(key=lambda v: v.version_number, reverse=True)
            latest = vers[0] if vers else None
            summaries.append(
                DocumentSummaryOut(
                    id=doc.id,
                    title=doc.title,
                    version_count=len(vers),
                    latest_version_number=latest.version_number if latest else None,
                    latest_access_tag=latest.access_tag if latest else None,
                    latest_uploaded_at=latest.created_at if latest else None,
                )
            )
        return summaries

    # ---- Ingestion & Documents Endpoints ----
    async def _execute_e2e_ingestion(
        job_id: str,
        project_id: str,
        filename: str,
        file_bytes: bytes,
        access_tag: str,
        document_id: str | None,
        delay_ms: int = 0,
    ) -> None:
        if is_job_cancelled(job_id):
            return
        mark_running(job_id, f"Bắt đầu xử lý tài liệu '{filename}'...")

        def check_cancel_and_update(
            pct: int,
            stage: JobStage,
            msg: str,
            done: int = 0,
            total: int = 0,
        ) -> None:
            if is_job_cancelled(job_id):
                raise JobCancelledError("Cancelled by user")
            update_job_progress(job_id, pct, stage, msg, done, total)

        try:
            tag = validate_access_tag(access_tag)
            content_hash = hashlib.sha256(file_bytes).hexdigest()
            check_cancel_and_update(15, JobStage.PARSING, f"Kiểm tra tệp '{filename}'...")

            if delay_ms > 0:
                for _ in range(max(1, delay_ms // 100)):
                    if is_job_cancelled(job_id):
                        raise JobCancelledError("Cancelled during processing")
                    await asyncio.sleep(0.1)

            if document_id:
                doc = STATE.documents.get(document_id)
                if doc is None or doc.project_id != project_id:
                    raise ValueError(f"Unknown document {document_id} in project {project_id}")
                existing = next(
                    (
                        v
                        for v in STATE.versions.values()
                        if v.document_id == doc.id and v.content_hash == content_hash
                    ),
                    None,
                )
                if existing is not None:
                    doc_chunks = sum(1 for c in STATE.chunks if c.version_id == existing.id)
                    mark_done(
                        job_id,
                        document_id=doc.id,
                        version_id=existing.id,
                        total_chunks=doc_chunks,
                        message=f"Tệp '{filename}' trùng khớp SHA-256, giữ nguyên phiên bản hiện có.",
                    )
                    return
                existing_vers = [v for v in STATE.versions.values() if v.document_id == doc.id]
                version_number = max((v.version_number for v in existing_vers), default=0) + 1
            else:
                doc_id = str(uuid.uuid4())
                doc = _StoredDocument(id=doc_id, project_id=project_id, title=filename)
                version_number = 1

            check_cancel_and_update(30, JobStage.PARSING, f"Đang trích xuất nội dung '{filename}'...")
            source_format = detect_format(filename)
            parser = get_parser(source_format)
            parsed = await asyncio.to_thread(parser.parse, file_bytes)
            meta = extract_metadata(parsed, fallback_title=filename)
            if meta.title and meta.title != filename and doc.title == filename:
                doc.title = meta.title

            check_cancel_and_update(50, JobStage.STORAGE, "Đang lưu trữ tệp gốc...")
            storage_key = f"{project_id}/{doc.id}/v{version_number}-{filename}"
            mime_type, _ = mimetypes.guess_type(filename)
            STATE.objects[storage_key] = (file_bytes, mime_type or "application/octet-stream")

            check_cancel_and_update(65, JobStage.CHUNKING, "Đang phân đoạn ngữ nghĩa...")
            if parsed.blocks:
                raw_chunks = StructureAwareChunker().chunk_blocks(parsed.blocks)
            else:
                raw_chunks = attach_text_locators(
                    FixedWindowChunker().chunk(parsed.text), source_format
                )

            if not raw_chunks and not parsed.text.strip():
                raise ValueError("Tệp tin không chứa văn bản có thể trích xuất.")

            total_chunks = len(raw_chunks)
            check_cancel_and_update(
                78,
                JobStage.EMBEDDING,
                f"Đang sinh vector embeddings cho {total_chunks} đoạn...",
                0,
                total_chunks,
            )
            vectors = await asyncio.to_thread(
                STATE.embedder.embed_documents, [c.text for c in raw_chunks]
            )

            if is_job_cancelled(job_id):
                STATE.objects.pop(storage_key, None)
                raise JobCancelledError("Cancelled before commit")

            STATE.documents[doc.id] = doc
            ver_id = str(uuid.uuid4())
            version = _StoredVersion(
                id=ver_id,
                document_id=doc.id,
                project_id=project_id,
                version_number=version_number,
                source_format=source_format,
                content_hash=content_hash,
                access_tag=tag,
                storage_key=storage_key,
                original_filename=filename,
                size_bytes=len(file_bytes),
            )
            STATE.versions[ver_id] = version

            for text_chunk, vec in zip(raw_chunks, vectors, strict=True):
                chunk_meta = dict(text_chunk.metadata or {})
                chunk_meta["document_id"] = doc.id
                chunk_meta["title"] = doc.title
                chunk_meta["original_filename"] = filename
                chunk_meta["source_format"] = source_format
                STATE.chunks.append(
                    _StoredChunk(
                        id=str(uuid.uuid4()),
                        document_id=doc.id,
                        version_id=ver_id,
                        project_id=project_id,
                        chunk_index=text_chunk.index,
                        text=text_chunk.text,
                        access_tag=tag,
                        embedding=vec,
                        metadata=chunk_meta,
                    )
                )

            invalidate_project_query_cache(project_id)
            STATE.notifications.insert(
                0,
                {
                    "id": str(uuid.uuid4()),
                    "title": "Đánh chỉ mục tài liệu thành công",
                    "message": f"Tài liệu '{filename}' đã tạo {total_chunks} đoạn vector.",
                    "type": "success",
                    "is_read": False,
                    "link": "/ingest",
                    "created_at": datetime.now(UTC).isoformat(),
                },
            )
            mark_done(
                job_id=job_id,
                document_id=doc.id,
                version_id=ver_id,
                total_chunks=total_chunks,
                message=f"Hoàn tất đánh chỉ mục '{filename}'!",
            )
        except JobCancelledError:
            return
        except Exception as exc:
            mark_failed(job_id, str(exc))

    @api.post("/ingest", response_model=IngestAcceptedResponse, status_code=202)
    async def ingest_doc(
        background_tasks: BackgroundTasks,
        file: UploadFile,
        project_id: Annotated[str, Form()],
        access_tag: Annotated[str, Form()],
        document_id: Annotated[str | None, Form()] = None,
        delay_ms: Annotated[int, Query(ge=0, le=10000)] = 0,
    ) -> IngestAcceptedResponse:
        file_bytes = await file.read()
        if not file.filename:
            raise HTTPException(status_code=400, detail="Missing filename")

        try:
            detect_format(file.filename)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        if len(file_bytes) == 0:
            raise HTTPException(
                status_code=400,
                detail="Tập tin tải lên rỗng (0 byte), không có nội dung để trích xuất.",
            )

        if len(file_bytes) > 50 * 1024 * 1024:
            raise HTTPException(
                status_code=413,
                detail="Tập tin tải lên vượt quá dung lượng tối đa cho phép (50MB)",
            )

        job = create_job(project_id=project_id, filename=file.filename)
        background_tasks.add_task(
            _execute_e2e_ingestion,
            job.job_id,
            project_id,
            file.filename,
            file_bytes,
            access_tag,
            document_id if document_id and document_id != "__new__" else None,
            delay_ms,
        )
        return IngestAcceptedResponse(
            job_id=job.job_id,
            status=job.status,
            stage=job.stage,
            progress=job.progress,
            message=job.message,
            filename=job.filename,
            project_id=job.project_id,
        )

    @api.get("/ingest/jobs", response_model=IngestJobListResponse)
    async def get_jobs_list(project_id: str | None = None) -> IngestJobListResponse:
        jobs = list_jobs(project_id=project_id, limit=50)
        items = [
            IngestJobStatusResponse(
                job_id=j.job_id,
                status=j.status,
                stage=j.stage,
                progress=j.progress,
                message=j.message,
                filename=j.filename,
                project_id=j.project_id,
                total_chunks=j.total_chunks,
                chunks_processed=j.chunks_processed,
                document_id=j.document_id,
                version_id=j.version_id,
                error=j.error,
                created_at=j.created_at,
                updated_at=j.updated_at,
            )
            for j in jobs
        ]
        return IngestJobListResponse(jobs=items, total=len(items))

    @api.get("/ingest/jobs/{job_id}", response_model=IngestJobStatusResponse)
    @api.get("/ingest/{job_id}", response_model=IngestJobStatusResponse)
    async def get_job_detail(job_id: str) -> IngestJobStatusResponse:
        j = get_job(job_id)
        if j is None:
            raise HTTPException(status_code=404, detail="Unknown job_id")
        return IngestJobStatusResponse(
            job_id=j.job_id,
            status=j.status,
            stage=j.stage,
            progress=j.progress,
            message=j.message,
            filename=j.filename,
            project_id=j.project_id,
            total_chunks=j.total_chunks,
            chunks_processed=j.chunks_processed,
            document_id=j.document_id,
            version_id=j.version_id,
            error=j.error,
            created_at=j.created_at,
            updated_at=j.updated_at,
        )

    @api.post("/ingest/jobs/{job_id}/cancel")
    async def cancel_job_endpoint(job_id: str) -> dict[str, str]:
        if get_job(job_id) is None:
            raise HTTPException(status_code=404, detail="Unknown job_id")
        if not cancel_job(job_id):
            raise HTTPException(status_code=400, detail="Job already in terminal state")
        return {"status": "cancelled", "job_id": job_id}

    @api.get("/documents/{document_id}/versions", response_model=list[DocumentVersionOut])
    async def list_doc_versions(document_id: str) -> list[DocumentVersionOut]:
        if document_id not in STATE.documents:
            raise HTTPException(status_code=404, detail="Unknown document_id")
        vers = [v for v in STATE.versions.values() if v.document_id == document_id]
        vers.sort(key=lambda v: v.version_number, reverse=True)
        return [
            DocumentVersionOut(
                id=v.id,
                version_number=v.version_number,
                access_tag=v.access_tag,
                original_filename=v.original_filename,
                source_format=v.source_format,
                size_bytes=v.size_bytes,
                created_at=v.created_at,
            )
            for v in vers
        ]

    @api.get("/documents/{document_id}/versions/{version_id}/url", response_model=FileUrlOut)
    async def get_doc_version_url(
        document_id: str,
        version_id: str,
        disposition: FileDisposition = "inline",
        target_format: Annotated[str | None, Query(alias="format")] = None,
    ) -> FileUrlOut:
        ver = STATE.versions.get(version_id)
        if ver is None or ver.document_id != document_id:
            raise HTTPException(status_code=404, detail="Unknown document_id/version_id")
        fmt_qs = f"&format={target_format}" if target_format else ""
        return FileUrlOut(
            url=f"/api/documents/{document_id}/versions/{version_id}/file?disposition={disposition}{fmt_qs}",
            expires_in_seconds=900,
        )

    @api.get("/documents/{document_id}/versions/{version_id}/file")
    async def stream_doc_version_file(
        document_id: str,
        version_id: str,
        disposition: FileDisposition = "inline",
    ) -> StreamingResponse:
        ver = STATE.versions.get(version_id)
        if ver is None or ver.document_id != document_id:
            raise HTTPException(status_code=404, detail="Unknown document_id/version_id")
        stored = STATE.objects.get(ver.storage_key)
        if stored is None:
            raise HTTPException(status_code=404, detail="Object bytes not found")
        raw_bytes, media_type = stored
        STATE.object_fetches[version_id] = STATE.object_fetches.get(version_id, 0) + 1
        quoted = urllib.parse.quote(ver.original_filename)
        headers = {
            "Content-Disposition": f'{disposition}; filename="{ver.original_filename}"; filename*=UTF-8\'\'{quoted}',
            "Cache-Control": "private, max-age=86400, immutable",
            "ETag": f'"{ver.content_hash}"',
        }
        return StreamingResponse(iter([raw_bytes]), media_type=media_type, headers=headers)

    @api.get("/documents/{document_id}/versions/{version_id}/sheet-grid", response_model=SheetGridOut)
    async def get_doc_sheet_grid(
        document_id: str,
        version_id: str,
        sheet: str,
        range: str | None = None,  # noqa: A002
        header_range: str | None = None,
        padding: int = 3,
    ) -> SheetGridOut:
        ver = STATE.versions.get(version_id)
        if ver is None or ver.document_id != document_id:
            raise HTTPException(status_code=404, detail="Unknown document_id/version_id")
        stored = STATE.objects.get(ver.storage_key)
        if stored is None:
            raise HTTPException(status_code=404, detail="File not found")
        wb = await asyncio.to_thread(workbook_cache.get, ver.id, lambda: stored[0])
        return await asyncio.to_thread(build_sheet_grid, wb, sheet, range, padding, header_range)

    @api.delete("/documents/{document_id}")
    async def remove_doc(document_id: str) -> dict[str, str]:
        doc = STATE.documents.pop(document_id, None)
        if doc is None:
            raise HTTPException(status_code=404, detail="Document not found")
        ver_ids = [vid for vid, v in STATE.versions.items() if v.document_id == document_id]
        for vid in ver_ids:
            ver = STATE.versions.pop(vid, None)
            if ver:
                STATE.objects.pop(ver.storage_key, None)
        STATE.chunks = [c for c in STATE.chunks if c.document_id != document_id]
        invalidate_project_query_cache(doc.project_id)
        return {"status": "success", "message": f"Deleted {document_id}"}

    # ---- Conversations & RAG Query Endpoints ----
    @api.get("/conversations")
    async def list_convs(
        project_id: str | None = None,
        x_user_id: Annotated[str | None, Header()] = None,
        tgl_e2e_uid: Annotated[str | None, Cookie()] = None,
    ) -> list[dict[str, Any]]:
        profile, _ = _resolve_user(x_user_id, None, tgl_e2e_uid)
        convs = [
            c
            for c in STATE.conversations.values()
            if c.user_id == profile.id and (not project_id or c.project_id == project_id)
        ]
        convs.sort(key=lambda c: c.updated_at, reverse=True)
        return [
            {
                "id": c.id,
                "title": c.title,
                "user_id": c.user_id,
                "created_at": c.created_at,
                "updated_at": c.updated_at,
            }
            for c in convs
        ]

    @api.get("/conversations/{conversation_id}")
    async def get_conv(conversation_id: str) -> dict[str, Any]:
        conv = STATE.conversations.get(conversation_id)
        if conv is None:
            raise HTTPException(status_code=404, detail="Conversation not found")
        return {
            "id": conv.id,
            "title": conv.title,
            "user_id": conv.user_id,
            "created_at": conv.created_at,
            "updated_at": conv.updated_at,
            "messages": [
                {
                    "id": m.id,
                    "conversation_id": m.conversation_id,
                    "role": m.role,
                    "content": m.content,
                    "citations": m.citations,
                    "abstained": m.abstained,
                    "confidence": m.confidence,
                    "stage_timings_ms": m.stage_timings_ms,
                    "created_at": m.created_at,
                }
                for m in conv.messages
            ],
        }

    @api.delete("/conversations/{conversation_id}")
    async def delete_conv(conversation_id: str) -> dict[str, str]:
        STATE.conversations.pop(conversation_id, None)
        return {"status": "deleted"}

    def _prepare_conv_and_filter(
        req: QueryRequest,
        x_user_id: str | None,
        x_access_tags: str | None,
        tgl_e2e_uid: str | None,
    ) -> tuple[_StoredConversation, list[dict[str, str]], AccessFilter]:
        profile, tags = _resolve_user(x_user_id, x_access_tags, tgl_e2e_uid)
        conv = STATE.conversations.get(req.conversation_id or "")
        history = [
            {"role": m.role, "content": m.content}
            for m in (conv.messages if conv else [])
            if m.role in ("user", "assistant") and m.content
        ]
        if conv is None:
            cid = req.conversation_id or str(uuid.uuid4())
            title = req.query.strip()
            if len(title) > 40:
                title = f"{title[:40]}..."
            conv = _StoredConversation(
                id=cid,
                project_id=req.project_id,
                user_id=profile.id,
                title=title,
            )
            STATE.conversations[cid] = conv
        conv.messages.append(
            _StoredMessage(
                id=str(uuid.uuid4()),
                conversation_id=conv.id,
                role="user",
                content=req.query,
            )
        )
        conv.updated_at = datetime.now(UTC).isoformat()
        af = AccessFilter.from_tags(tags, project_id=req.project_id or conv.project_id)
        return conv, history, af

    @api.post("/query", response_model=QueryResponse)
    async def query_sync(
        req: QueryRequest,
        response: Response,
        x_user_id: Annotated[str | None, Header()] = None,
        x_access_tags: Annotated[str | None, Header()] = None,
        tgl_e2e_uid: Annotated[str | None, Cookie()] = None,
    ) -> QueryResponse:
        conv, history, af = _prepare_conv_and_filter(req, x_user_id, x_access_tags, tgl_e2e_uid)
        pipeline = _build_e2e_pipeline()
        result = await pipeline.run(req.query, af, conversation_history=history)
        response.headers["X-RAG-Cache"] = "HIT" if result.cache_hit else "MISS"
        citations_json = [c.model_dump(mode="json") for c in result.citations]
        msg_id = str(uuid.uuid4())
        conv.messages.append(
            _StoredMessage(
                id=msg_id,
                conversation_id=conv.id,
                role="assistant",
                content=result.answer,
                citations=citations_json,
                abstained=result.abstained,
                confidence=result.confidence,
                stage_timings_ms=result.stage_timings_ms,
            )
        )
        return QueryResponse(
            query_id=msg_id,
            conversation_id=conv.id,
            answer=result.answer,
            citations=[CitationOut(**c) for c in citations_json],
            abstained=result.abstained,
            confidence=result.confidence,
            cache_hit=result.cache_hit,
            stage_timings_ms=result.stage_timings_ms,
        )

    @api.post("/query/stream")
    async def query_sse(
        req: QueryRequest,
        x_user_id: Annotated[str | None, Header()] = None,
        x_access_tags: Annotated[str | None, Header()] = None,
        tgl_e2e_uid: Annotated[str | None, Cookie()] = None,
    ) -> StreamingResponse:
        conv, history, af = _prepare_conv_and_filter(req, x_user_id, x_access_tags, tgl_e2e_uid)
        pipeline = _build_e2e_pipeline()
        is_hit = pipeline.has_cached_result(req.query, af, history)

        async def _sse() -> AsyncIterator[str]:
            try:
                async for event in pipeline.run_stream(req.query, af, conversation_history=history):
                    if event.get("type") == "done":
                        citations_json = [c.model_dump(mode="json") for c in event["citations"]]
                        msg_id = str(uuid.uuid4())
                        conv.messages.append(
                            _StoredMessage(
                                id=msg_id,
                                conversation_id=conv.id,
                                role="assistant",
                                content=event["answer"],
                                citations=citations_json,
                                abstained=event["abstained"],
                                confidence=event["confidence"],
                                stage_timings_ms=event["stage_timings_ms"],
                            )
                        )
                        done_payload = {
                            "type": "done",
                            "query_id": msg_id,
                            "conversation_id": conv.id,
                            "answer": event["answer"],
                            "citations": citations_json,
                            "abstained": event["abstained"],
                            "confidence": event["confidence"],
                            "cache_hit": bool(event.get("cache_hit", False)),
                            "stage_timings_ms": event["stage_timings_ms"],
                        }
                        yield f"data: {json.dumps(done_payload, ensure_ascii=False)}\n\n"
                    else:
                        yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
            except asyncio.CancelledError:
                return

        return StreamingResponse(
            _sse(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
                "X-RAG-Cache": "HIT" if is_hit else "MISS",
            },
        )

    # ---- Supporting UI Endpoints (Feedback, Notifications, OpenProject) ----
    @api.post("/feedback")
    async def save_feedback() -> dict[str, str]:
        return {"status": "ok"}

    @api.get("/notifications")
    async def get_notifications() -> dict[str, Any]:
        unread = sum(1 for n in STATE.notifications if not n.get("is_read"))
        return {"items": STATE.notifications[:20], "unread_count": unread}

    @api.post("/notifications/read-all")
    async def mark_all_notifications_read() -> dict[str, str]:
        for n in STATE.notifications:
            n["is_read"] = True
        return {"status": "ok"}

    @api.get("/openproject/service-status")
    async def op_service_status() -> dict[str, Any]:
        return {"is_configured": False, "is_healthy": True, "mode": "live-e2e", "message": "Ready"}

    @api.get("/openproject/vpn-config/{project_id}")
    async def op_vpn_status(project_id: str) -> dict[str, Any]:
        return {"status": "none", "project_id": project_id, "has_config": False, "message": "None"}

    @api.get("/openproject/config/{project_id}")
    async def op_config(project_id: str) -> dict[str, Any]:
        raise HTTPException(status_code=404, detail=f"No OpenProject config for {project_id}")

    @api.get("/openproject/sync/status/{project_id}")
    async def op_sync_status(project_id: str) -> dict[str, Any]:
        return {
            "job_id": "none",
            "project_id": project_id,
            "status": "idle",
            "progress": 0,
            "message": "",
            "tickets_processed": 0,
            "tickets_updated": 0,
            "total_tickets": 0,
        }

    app.include_router(api, prefix="/api")
    app.include_router(api)
    return app


e2e_app = create_e2e_app()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run TGL RAG Live E2E FastAPI server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8008)
    args = parser.parse_args()
    uvicorn.run(e2e_app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
