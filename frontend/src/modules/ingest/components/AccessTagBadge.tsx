import { Tag } from "antd";
import type { AccessTag } from "@/modules/shared/types/api";

const COLOR: Record<AccessTag, string> = {
  public: "green",
  internal: "blue",
  confidential: "red",
};

export function AccessTagBadge({ tag }: { tag: AccessTag }) {
  return (
    <Tag color={COLOR[tag]} className="font-semibold uppercase tracking-wider text-[11px] px-2 py-0.5 border-0">
      {tag}
    </Tag>
  );
}
