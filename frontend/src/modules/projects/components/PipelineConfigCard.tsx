"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getPipelineConfig, type PipelineConfig } from "@/modules/projects/api/pipelineConfigApi";

interface SpecItem {
  label: string;
  value: string;
  detail: string;
  warning?: string;
}

export function PipelineConfigCard() {
  const { t } = useTranslation();
  const [config, setConfig] = useState<PipelineConfig | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    getPipelineConfig()
      .then((data) => active && setConfig(data))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, []);

  const items: SpecItem[] = config
    ? [
        {
          label: t("settings.spec_embedding_model"),
          value: config.embedding_model,
          detail: t("settings.spec_vector_dim", { dim: config.embedding_dim }),
        },
        {
          label: t("settings.spec_chunking_strategy"),
          value: t("settings.spec_chunking_name"),
          detail: t("settings.spec_chunk_window", {
            words: config.flat_chunk_words,
            overlap: config.flat_chunk_overlap_words,
            structured: config.structured_chunk_max_words,
          }),
        },
        {
          label: t("settings.spec_retrieval_strategy"),
          value:
            config.retrieval_backend === "stub"
              ? t("settings.spec_retrieval_stub")
              : config.lexical_backend === "bm25_full"
                ? t("settings.spec_retrieval_bm25")
                : t("settings.spec_retrieval_fts"),
          detail: t("settings.spec_topk_candidates", {
            k: config.retrieval_top_k,
            aggregate: config.aggregate_retrieval_top_k,
          }),
        },
        {
          label: t("settings.spec_rank_fusion"),
          value: "Reciprocal Rank Fusion (RRF)",
          detail: t("settings.spec_smooth_constant", {
            k: config.rrf_k,
            bm25: config.bm25_weight,
            dense: config.dense_weight,
          }),
        },
        {
          label: t("settings.spec_reranker_module"),
          value: config.reranker_model ?? t("settings.spec_reranker_none"),
          detail: config.rerank_candidates
            ? t("settings.spec_topk_llm_reranked", {
                candidates: config.rerank_candidates,
                k: config.rerank_top_k,
                aggregate: config.aggregate_rerank_top_k,
              })
            : t("settings.spec_topk_llm", {
                k: config.rerank_top_k,
                aggregate: config.aggregate_rerank_top_k,
              }),
        },
        {
          label: t("settings.spec_guardrail"),
          value: `τ = ${config.guardrail_tau}`,
          detail: t("settings.spec_guardrail_desc"),
          warning: config.guardrail_score_effective
            ? undefined
            : t("settings.spec_guardrail_ineffective"),
        },
      ]
    : [];

  return (
    <div className="bg-surface-container-lowest p-space-md sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-surface-container-high">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-primary text-[22px]">tune</span>
          <h2 className="font-headline-sm text-sm font-bold text-on-surface">
            {t("settings.pipeline_config_title")}
          </h2>
        </div>
        <span className="text-[11px] px-2 py-0.5 rounded bg-primary/10 text-primary font-semibold font-code-sm">
          core.config.Settings
        </span>
      </div>

      {!config ? (
        <p className="text-xs text-on-surface-variant">
          {failed ? t("settings.pipeline_config_error") : t("settings.pipeline_config_loading")}
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-space-md">
          {items.map((item) => (
            <div
              key={item.label}
              className="p-3 bg-surface-container-low rounded-lg space-y-1 border border-outline-variant/20"
            >
              <span className="text-[11px] text-on-surface-variant font-medium">{item.label}</span>
              <p className="text-xs font-bold text-on-surface break-words">{item.value}</p>
              <p className="text-[10px] text-on-surface-variant">{item.detail}</p>
              {item.warning && (
                <p className="flex items-start gap-1 text-[10px] text-error font-medium">
                  <span className="material-symbols-outlined text-[14px]">warning</span>
                  <span>{item.warning}</span>
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
