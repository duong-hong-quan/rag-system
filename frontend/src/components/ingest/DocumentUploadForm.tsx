"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { AccessTagBadge } from "@/components/ingest/AccessTagBadge";
import { uploadDocument } from "@/lib/api/ingestApi";
import type { AccessTag, DocumentSummary } from "@/types/api";

const ACCEPTED_EXTENSIONS = ".pdf,.docx,.xlsx,.xls,.md,.markdown,.txt";
const ACCESS_TAGS: AccessTag[] = ["public", "internal", "confidential"];
const NEW_DOCUMENT = "__new__";

interface DocumentUploadFormProps {
  projectId: string;
  existingDocuments: DocumentSummary[];
  onJobCreated: (jobId: string, filename: string) => void;
}

export function DocumentUploadForm({
  projectId,
  existingDocuments,
  onJobCreated,
}: DocumentUploadFormProps) {
  const [file, setFile] = useState<File | null>(null);
  const [accessTag, setAccessTag] = useState<AccessTag>("internal");
  const [targetDocumentId, setTargetDocumentId] = useState<string>(NEW_DOCUMENT);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) return;

    setSubmitting(true);
    setError(null);
    try {
      const documentId = targetDocumentId === NEW_DOCUMENT ? null : targetDocumentId;
      const accepted = await uploadDocument(file, projectId, accessTag, documentId);
      onJobCreated(accepted.job_id, file.name);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label className="mb-1 block text-xs font-medium text-fg-secondary" htmlFor="ingest-target">
          Document
        </label>
        <Select
          id="ingest-target"
          value={targetDocumentId}
          onChange={(event) => setTargetDocumentId(event.target.value)}
        >
          <option value={NEW_DOCUMENT}>New document</option>
          {existingDocuments.map((doc) => (
            <option key={doc.id} value={doc.id}>
              New version of &quot;{doc.title}&quot; (currently v{doc.latest_version_number})
            </option>
          ))}
        </Select>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-fg-secondary" htmlFor="ingest-file">
          File
        </label>
        <input
          id="ingest-file"
          ref={inputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          className="block w-full text-sm text-fg-secondary
            file:mr-3 file:rounded-md file:border-0 file:bg-surface-raised file:px-3 file:py-2
            file:text-sm file:font-medium file:text-fg-primary hover:file:bg-accent-subtle"
        />
        <p className="mt-1 text-xs text-fg-muted">PDF, DOCX, Excel (XLSX), Markdown, or plain text.</p>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-fg-secondary" htmlFor="ingest-access-tag">
          Access tag
        </label>
        <div className="flex items-center gap-2">
          <Select
            id="ingest-access-tag"
            value={accessTag}
            onChange={(event) => setAccessTag(event.target.value as AccessTag)}
            className="flex-1"
          >
            {ACCESS_TAGS.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </Select>
          <AccessTagBadge tag={accessTag} />
        </div>
        <p className="mt-1 text-xs text-fg-muted">
          Controls which callers can retrieve this document&apos;s chunks at query time.
        </p>
      </div>

      {error && <p className="text-xs text-danger">{error}</p>}

      <Button type="submit" disabled={!file || submitting}>
        {submitting ? "Uploading…" : "Upload document"}
      </Button>
    </form>
  );
}
