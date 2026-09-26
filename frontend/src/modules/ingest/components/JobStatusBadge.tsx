import { Tag } from "antd";
import {
  CheckCircleOutlined,
  SyncOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  StopOutlined,
} from "@ant-design/icons";
import type { IngestJobStage, IngestJobStatus } from "@/modules/shared/types/api";

const STAGE_LABELS: Record<IngestJobStage, { label: string; color: string }> = {
  queued: { label: "Hàng đợi", color: "default" },
  parsing: { label: "Trích xuất", color: "blue" },
  storage: { label: "Lưu MinIO", color: "cyan" },
  chunking: { label: "Cắt đoạn", color: "geekblue" },
  embedding: { label: "Tạo Vector", color: "purple" },
  indexing: { label: "Lập chỉ mục", color: "indigo" },
  completed: { label: "Hoàn tất", color: "success" },
  failed: { label: "Thất bại", color: "error" },
  cancelled: { label: "Đã hủy", color: "default" },
};

export function JobStatusBadge({
  status,
  stage,
}: {
  status: IngestJobStatus;
  stage?: IngestJobStage;
}) {
  if (status === "done") {
    return (
      <Tag icon={<CheckCircleOutlined />} color="success" className="font-medium">
        HOÀN THÀNH
      </Tag>
    );
  }

  if (status === "cancelled") {
    return (
      <Tag icon={<StopOutlined />} color="default" className="font-medium">
        ĐÃ HỦY
      </Tag>
    );
  }

  if (status === "running") {
    const stageInfo = stage ? STAGE_LABELS[stage] : null;
    return (
      <Tag icon={<SyncOutlined spin />} color="processing" className="font-medium">
        {stageInfo ? stageInfo.label.toUpperCase() : "ĐANG XỬ LÝ"}
      </Tag>
    );
  }

  if (status === "failed") {
    return (
      <Tag icon={<CloseCircleOutlined />} color="error" className="font-medium">
        THẤT BẠI
      </Tag>
    );
  }

  return (
    <Tag icon={<ClockCircleOutlined />} color="default" className="font-medium">
      ĐANG CHỜ
    </Tag>
  );
}

