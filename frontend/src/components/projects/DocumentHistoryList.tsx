"use client";

import { useEffect, useState } from "react";
import { AccessTagBadge } from "@/components/ingest/AccessTagBadge";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { DocumentVersionList } from "@/components/projects/DocumentVersionList";
import { listProjectDocuments } from "@/lib/api/projectApi";
import type { DocumentSummary } from "@/types/api";

interface DocumentHistoryListProps {
  projectId: string;
  /** Bump this to force a re-fetch (e.g. after an ingest job completes). */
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, refreshToken]);

  const toggle = (documentId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(documentId)) next.delete(documentId);
      else next.add(documentId);
      return next;
    });
  };

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (documents === null) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }
  if (documents.length === 0) {
    return <p className="text-sm text-fg-muted">No documents in this project yet.</p>;
  }

  return (
    <div className="space-y-2">
      {documents.map((doc) => (
        <Card key={doc.id} className="p-0">
          <button
            type="button"
            onClick={() => toggle(doc.id)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg-primary">{doc.title}</p>
              <p className="text-xs text-fg-muted">
                {doc.version_count} version{doc.version_count === 1 ? "" : "s"}
                {doc.latest_uploaded_at &&
                  ` · last uploaded ${new Date(doc.latest_uploaded_at).toLocaleString()}`}
              </p>
            </div>
            {doc.latest_access_tag && <AccessTagBadge tag={doc.latest_access_tag} />}
          </button>
          {expanded.has(doc.id) && (
            <div className="border-t border-black/5 px-4 py-2">
              <DocumentVersionList documentId={doc.id} />
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}
