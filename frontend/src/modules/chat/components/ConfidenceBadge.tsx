import { Badge } from "@/modules/shared/components/ui/Badge";

export function ConfidenceBadge({ confidence }: { confidence: number }) {
  const tone = confidence >= 0.7 ? "success" : confidence >= 0.4 ? "warning" : "danger";
  return <Badge tone={tone}>{Math.round(confidence * 100)}% confidence</Badge>;
}
