import { Badge } from "@/components/ui/Badge";
import type { IngestJobStatus } from "@/types/api";

const TONE: Record<IngestJobStatus, "neutral" | "accent" | "success" | "danger"> = {
  pending: "neutral",
  running: "accent",
  done: "success",
  failed: "danger",
};

export function JobStatusBadge({ status }: { status: IngestJobStatus }) {
  return <Badge tone={TONE[status]}>{status}</Badge>;
}
