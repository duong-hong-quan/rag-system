"use client";

import { useEffect, useState } from "react";
import { AccessTagBadge } from "@/modules/ingest/components/AccessTagBadge";
import { Skeleton } from "@/modules/shared/components/ui/Skeleton";
import { DocumentVersionList } from "@/modules/projects/components/DocumentVersionList";
import { listProjectDocuments } from "@/modules/projects/api/projectApi";
import type { DocumentSummary } from "@/modules/shared/types/api";
import { FileTextOutlined, RightOutlined, DownOutlined } from "@ant-design/icons";

interface DocumentHistoryListProps {
  projectId: string;
  refreshToken: number;
  onLoaded?: (documents: DocumentSummary[]) => void;
}

export function DocumentHistoryList({ projectId, refreshToken, onLoaded }: DocumentHistoryListProps) {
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
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load documents");
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, refreshToken, onLoaded]);

  const toggle = (documentId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(documentId)) next.delete(documentId);
      else next.add(documentId);
      return next;
    });
  };

  if (error) return <p className="text-sm text-red-500">{error}</p>;
  if (documents === null) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }
  if (documents.length === 0) {
    return <p className="text-sm text-gray-400 italic">Chưa có tài liệu nào trong dự án này.</p>;
  }

  return (
    <div className="space-y-3">
      {documents.map((doc) => {
        const isExpanded = expanded.has(doc.id);
        return (
          <div
            key={doc.id}
            className="rounded-xl border border-gray-200 bg-white overflow-hidden shadow-2xs transition-all hover:border-blue-300"
          >
            <button
              type="button"
              onClick={() => toggle(doc.id)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-gray-50/50 transition-all"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <FileTextOutlined className="text-lg" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-gray-900">{doc.title}</p>
                  <p className="text-xs text-gray-500">
                    {doc.version_count} phiên bản
                    {doc.latest_uploaded_at &&
                      ` · Tải lên gần nhất ${new Date(doc.latest_uploaded_at).toLocaleString()}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {doc.latest_access_tag && <AccessTagBadge tag={doc.latest_access_tag} />}
                {isExpanded ? (
                  <DownOutlined className="text-xs text-gray-400" />
                ) : (
                  <RightOutlined className="text-xs text-gray-400" />
                )}
              </div>
            </button>
            {isExpanded && (
              <div className="border-t border-gray-100 bg-gray-50/50 px-4 py-3">
                <DocumentVersionList documentId={doc.id} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
