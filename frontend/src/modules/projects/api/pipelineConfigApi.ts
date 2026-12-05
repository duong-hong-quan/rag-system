import { apiFetch } from "@/modules/shared/api/client";

export interface PipelineConfig {
  embedding_model: string;
  embedding_dim: number;
  flat_chunk_words: number;
  flat_chunk_overlap_words: number;
  structured_chunk_max_words: number;
  retrieval_backend: "stub" | "hybrid";
  lexical_backend: "fts" | "bm25_full";
  retrieval_top_k: number;
  aggregate_retrieval_top_k: number;
  rrf_k: number;
  bm25_weight: number;
  dense_weight: number;
  reranker: "cross_encoder" | "colbert" | "identity";
  reranker_model: string | null;
  rerank_candidates: number | null;
  rerank_top_k: number;
  aggregate_rerank_top_k: number;
  guardrail_tau: number;
  guardrail_score_effective: boolean;
}

export async function getPipelineConfig(): Promise<PipelineConfig> {
  const response = await apiFetch("/system/pipeline-config");
  if (!response.ok) throw new Error(`Get pipeline config failed: ${response.status}`);
  return response.json();
}
