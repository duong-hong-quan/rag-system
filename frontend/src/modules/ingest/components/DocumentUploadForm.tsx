"use client";

import { useState } from "react";
import { Upload, Select, message } from "antd";
import { useTranslation } from "react-i18next";
import { uploadDocument } from "@/modules/ingest/api/ingestApi";
import type { AccessTag, DocumentSummary } from "@/modules/shared/types/api";
import { AccessTagBadge } from "@/modules/ingest/components/AccessTagBadge";

const { Dragger } = Upload;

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
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [accessTag, setAccessTag] = useState<AccessTag>("internal");
  const [targetDocumentId, setTargetDocumentId] = useState<string>(NEW_DOCUMENT);
  const [submitting, setSubmitting] = useState(false);

  const handleUpload = async () => {
    if (!file) {
      message.warning(t("documents.toast_no_file", "Vui lòng chọn tệp tài liệu để tải lên."));
      return;
    }

    setSubmitting(true);
    try {
      const documentId = targetDocumentId === NEW_DOCUMENT ? null : targetDocumentId;
      const accepted = await uploadDocument(file, projectId, accessTag, documentId);
      onJobCreated(accepted.job_id, file.name);
      message.success(t("documents.toast_modal_queued", { name: file.name }));
      setFile(null);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : t("documents.upload_failed", "Tải tài liệu lên thất bại.");
      message.error(errorMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const docOptions = [
    { label: t("documents.studio_target_new", "Tạo tài liệu mới"), value: NEW_DOCUMENT },
    ...existingDocuments.map((doc) => ({
      label: t("documents.studio_target_upgrade", {
        name: doc.title,
        next: (doc.latest_version_number || 1) + 1,
      }),
      value: doc.id,
    })),
  ];

  return (
    <div className="space-y-4">
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-on-surface">
          {t("documents.studio_target_label", "Tài liệu đích")}
        </label>
        <Select
          value={targetDocumentId}
          onChange={setTargetDocumentId}
          options={docOptions}
          size="large"
          className="w-full"
        />
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-semibold text-on-surface">
          {t("documents.studio_upload_title", "Tải tệp tài liệu")}
        </label>
        <Dragger
          name="file"
          multiple={false}
          beforeUpload={(selectedFile) => {
            setFile(selectedFile);
            return false;
          }}
          onRemove={() => setFile(null)}
          fileList={file ? [{ uid: file.name, name: file.name, status: "done" }] : []}
          className="bg-surface-container-low hover:border-primary rounded-xl"
        >
          <p className="ant-upload-drag-icon text-primary">
            <span className="material-symbols-outlined text-4xl text-primary">cloud_upload</span>
          </p>
          <p className="ant-upload-text text-sm font-medium text-on-surface">
            {t("documents.dropzone_title", "Nhấn hoặc kéo thả tệp vào đây để tải lên")}
          </p>
          <p className="ant-upload-hint text-xs text-on-surface-variant">
            {t("documents.dropzone_subtitle", "Hỗ trợ PDF, DOCX, Excel (XLSX, XLS), Markdown (.md), hoặc Text (.txt)")}
          </p>
        </Dragger>
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-semibold text-on-surface">
          {t("documents.access_tag_label", "Cấp độ bảo mật tài liệu")}
        </label>
        <div className="flex items-center gap-3">
          <Select
            value={accessTag}
            onChange={(val) => setAccessTag(val as AccessTag)}
            options={ACCESS_TAGS.map((tag) => ({ label: tag.toUpperCase(), value: tag }))}
            size="large"
            className="flex-1"
          />
          <AccessTagBadge tag={accessTag} />
        </div>
        <p className="mt-1 text-xs text-on-surface-variant">
          {t("documents.access_tag_annotation", "Phân định quyền truy xuất theo nhóm bảo mật.")}
        </p>
      </div>

      <button
        type="button"
        disabled={!file || submitting}
        onClick={handleUpload}
        className="w-full py-2.5 px-4 rounded-lg bg-primary hover:bg-primary-container text-on-primary text-xs sm:text-sm font-semibold shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
      >
        <span className={`material-symbols-outlined text-[18px] ${submitting ? "animate-spin" : ""}`}>
          {submitting ? "progress_activity" : "cloud_upload"}
        </span>
        <span>
          {submitting
            ? t("documents.modal_btn_uploading", "Đang tải lên...")
            : t("documents.modal_btn_submit", "Tải tài liệu lên")}
        </span>
      </button>
    </div>
  );
}
