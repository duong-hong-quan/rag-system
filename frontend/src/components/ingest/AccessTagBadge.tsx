import { Badge } from "@/components/ui/Badge";
import type { AccessTag } from "@/types/api";

const TONE: Record<AccessTag, "neutral" | "accent" | "danger"> = {
  public: "neutral",
  internal: "accent",
  confidential: "danger",
};

export function AccessTagBadge({ tag }: { tag: AccessTag }) {
  return <Badge tone={TONE[tag]}>{tag}</Badge>;
}
