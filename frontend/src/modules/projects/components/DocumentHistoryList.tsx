"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccessTagBadge } from "@/modules/ingest/components/AccessTagBadge";
import { Skeleton } from "@/modules/shared/components/ui/Skeleton";
import { DocumentVersionList } from "@/modules/projects/components/DocumentVersionList";
import { listProjectDocuments } from "@/modules/projects/api/projectApi";
import type { DocumentSummary } from "@/modules/shared/types/api";

interface DocumentHistoryListProps {
  projectId: string;
  refreshToken: number;
  onLoaded?: (documents: DocumentSummary[]) => void;
}

export function DocumentHistoryList({
  projectId,
  refreshToken,
  onLoaded,
}: DocumentHistoryListProps) {
  const { t, i18n } = useTranslation();
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    listProjectDocuments(projectId)
      .then((docs) => {
        if (cancelled) return;
        setDocuments(docs);
        onLoaded?.(docs);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t("common.error_occurred", "Có lỗi xảy ra"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, refreshToken, onLoaded, t]);

  const toggle = (documentId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(documentId)) next.delete(documentId);
      else next.add(documentId);
      return next;
    });
  };

  if (error) return <p className="text-sm text-error">{error}</p>;
  if (documents === null) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }
  if (documents.length === 0) {
    return (
      <p className="text-sm text-on-surface-variant italic">
        {t("documents.empty_repo_title")}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {documents.map((doc) => {
        const isExpanded = expanded.has(doc.id);
        return (
          <div
            key={doc.id}
            className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest overflow-hidden shadow-2xs transition-all hover:border-primary/40"
          >
            <button
              type="button"
              onClick={() => toggle(doc.id)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-surface-container-low transition-all"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <span className="material-symbols-outlined text-[20px]">description</span>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-on-surface">{doc.title}</p>
                  <p className="text-xs text-on-surface-variant">
                    {t("documents.version_count_suffix", { count: doc.version_count })}
                    {doc.latest_uploaded_at &&
                      ` · ${new Date(doc.latest_uploaded_at).toLocaleString(
                        i18n.language === "vi" ? "vi-VN" : "en-US"
                      )}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {doc.latest_access_tag && <AccessTagBadge tag={doc.latest_access_tag} />}
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant">
                  {isExpanded ? "expand_more" : "chevron_right"}
                </span>
              </div>
            </button>
            {isExpanded && (
              <div className="border-t border-outline-variant/20 bg-surface-container-low px-4 py-3">
                <DocumentVersionList documentId={doc.id} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
