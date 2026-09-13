"use client";

import { useState } from "react";
import { Upload, Select, Button, message } from "antd";
import { InboxOutlined, UploadOutlined } from "@ant-design/icons";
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
  const [file, setFile] = useState<File | null>(null);
  const [accessTag, setAccessTag] = useState<AccessTag>("internal");
  const [targetDocumentId, setTargetDocumentId] = useState<string>(NEW_DOCUMENT);
  const [submitting, setSubmitting] = useState(false);

  const handleUpload = async () => {
    if (!file) {
      message.warning("Vui lòng chọn file tài liệu để upload.");
      return;
    }

    setSubmitting(true);
    try {
      const documentId = targetDocumentId === NEW_DOCUMENT ? null : targetDocumentId;
      const accepted = await uploadDocument(file, projectId, accessTag, documentId);
      onJobCreated(accepted.job_id, file.name);
      message.success(`Đã nhận file "${file.name}" vào tiến trình xử lý!`);
      setFile(null);
    } catch (err: any) {
      message.error(err.message || "Upload tài liệu thất bại.");
    } finally {
      setSubmitting(false);
    }
  };

  const docOptions = [
    { label: "Tạo tài liệu mới (New document)", value: NEW_DOCUMENT },
    ...existingDocuments.map((doc) => ({
      label: `Tạo phiên bản mới cho "${doc.title}" (v${doc.latest_version_number})`,
      value: doc.id,
    })),
  ];

  return (
    <div className="space-y-4">
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-gray-700">Tài liệu đích</label>
        <Select
          value={targetDocumentId}
          onChange={setTargetDocumentId}
          options={docOptions}
          size="large"
          className="w-full"
        />
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-semibold text-gray-700">Tải file tài liệu</label>
        <Dragger
          name="file"
          multiple={false}
          beforeUpload={(selectedFile) => {
            setFile(selectedFile);
            return false;
          }}
          onRemove={() => setFile(null)}
          fileList={file ? [file as any] : []}
          className="bg-gray-50/50 hover:border-blue-500 rounded-xl"
        >
          <p className="ant-upload-drag-icon text-blue-600">
            <InboxOutlined className="text-4xl text-blue-600" />
          </p>
          <p className="ant-upload-text text-sm font-medium text-gray-800">
            Nhấn hoặc kéo thả file vào đây để tải lên
          </p>
          <p className="ant-upload-hint text-xs text-gray-500">
            Hỗ trợ định dạng PDF, DOCX, Excel (XLSX, XLS), Markdown (.md), hoặc Text (.txt)
          </p>
        </Dragger>
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-semibold text-gray-700">Cấp độ bảo mật tài liệu</label>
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
        <p className="mt-1 text-xs text-gray-500">
          Quyết định quyền của người dùng có thể tra cứu các đoạn trích của tài liệu này.
        </p>
      </div>

      <Button
        type="primary"
        icon={<UploadOutlined />}
        size="large"
        loading={submitting}
        disabled={!file}
        onClick={handleUpload}
        block
        className="bg-blue-600 hover:bg-blue-500 font-semibold shadow-xs"
      >
        {submitting ? "Đang tải lên..." : "Tải tài liệu lên"}
      </Button>
    </div>
  );
}
