"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccessTagBadge } from "@/modules/ingest/components/AccessTagBadge";
import { Button } from "@/modules/shared/components/ui/Button";
import { Skeleton } from "@/modules/shared/components/ui/Skeleton";
import { getVersionUrl, listVersions } from "@/modules/projects/api/documentApi";
import type { DocumentVersion } from "@/modules/shared/types/api";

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
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
}

export function DocumentVersionList({ documentId }: { documentId: string }) {
  const { t, i18n } = useTranslation();
  const [versions, setVersions] = useState<DocumentVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listVersions(documentId)
      .then((v) => {
        if (!cancelled) setVersions(v);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t("common.error_occurred", "Có lỗi xảy ra"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [documentId, t]);

  if (error) return <p className="text-xs text-error">{error}</p>;
  if (versions === null) {
    return (
      <div className="space-y-1 py-1">
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-6 w-full" />
      </div>
    );
  }
  if (versions.length === 0) {
    return (
      <p className="text-xs text-on-surface-variant">
        {t("documents.toast_no_version")}
      </p>
    );
  }

  return (
    <div className="space-y-1 py-1">
      {versions.map((version) => (
        <div
          key={version.id}
          className="flex items-center justify-between gap-3 rounded-lg bg-surface-container-lowest border border-outline-variant/20 px-3 py-2"
        >
          <div className="min-w-0">
            <p className="truncate text-sm text-on-surface">
              v{version.version_number} — {version.original_filename}
            </p>
            <p className="text-xs text-on-surface-variant">
              {formatBytes(version.size_bytes)} ·{" "}
              {new Date(version.created_at).toLocaleString(
                i18n.language === "vi" ? "vi-VN" : "en-US"
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <AccessTagBadge tag={version.access_tag} />
            <Button type="button" variant="ghost" onClick={() => viewFile(documentId, version.id)}>
              {t("documents.inspector_btn_view_original")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => downloadFile(documentId, version.id, version.original_filename)}
            >
              {t("documents.inspector_btn_download")}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
