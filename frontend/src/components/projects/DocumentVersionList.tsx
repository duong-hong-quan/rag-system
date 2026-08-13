"use client";

import { useEffect, useState } from "react";
import { AccessTagBadge } from "@/components/ingest/AccessTagBadge";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { getVersionUrl, listVersions } from "@/lib/api/documentApi";
import type { DocumentVersion } from "@/types/api";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

async function viewFile(documentId: string, versionId: string) {
  const { url } = await getVersionUrl(documentId, versionId, "inline");
  window.open(url, "_blank", "noopener,noreferrer");
}

async function downloadFile(documentId: string, versionId: string, filename: string) {
  const { url } = await getVersionUrl(documentId, versionId, "attachment");
  // An anchor + click (not window.open) so cross-origin presigned URLs honor
  // the server's Content-Disposition instead of hitting popup/data: URL
  // navigation restrictions some browsers apply to window.open.
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
}

export function DocumentVersionList({ documentId }: { documentId: string }) {
  const [versions, setVersions] = useState<DocumentVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listVersions(documentId)
      .then((v) => {
        if (!cancelled) setVersions(v);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load versions");
      });
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  if (error) return <p className="text-xs text-danger">{error}</p>;
  if (versions === null) {
    return (
      <div className="space-y-1 py-1">
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-6 w-full" />
      </div>
    );
  }
  if (versions.length === 0) {
    return <p className="text-xs text-fg-muted">No versions.</p>;
  }

  return (
    <div className="space-y-1 py-1">
      {versions.map((version) => (
        <div
          key={version.id}
          className="flex items-center justify-between gap-3 rounded-md bg-surface-raised px-3 py-2"
        >
          <div className="min-w-0">
            <p className="truncate text-sm text-fg-primary">
              v{version.version_number} — {version.original_filename}
            </p>
            <p className="text-xs text-fg-muted">
              {formatBytes(version.size_bytes)} · {new Date(version.created_at).toLocaleString()}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <AccessTagBadge tag={version.access_tag} />
            <Button type="button" variant="ghost" onClick={() => viewFile(documentId, version.id)}>
              View
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => downloadFile(documentId, version.id, version.original_filename)}
            >
              Download
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
