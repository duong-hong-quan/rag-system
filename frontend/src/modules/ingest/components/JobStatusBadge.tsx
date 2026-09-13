import { Tag } from "antd";
import {
  CheckCircleOutlined,
  SyncOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
} from "@ant-design/icons";
import type { IngestJobStatus } from "@/modules/shared/types/api";

export function JobStatusBadge({ status }: { status: IngestJobStatus }) {
  if (status === "done") {
    return (
      <Tag icon={<CheckCircleOutlined />} color="success" className="font-medium">
        HOÀN THÀNH
      </Tag>
    );
  }

  if (status === "running") {
    return (
      <Tag icon={<SyncOutlined spin />} color="processing" className="font-medium">
        ĐANG XỬ LÝ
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
