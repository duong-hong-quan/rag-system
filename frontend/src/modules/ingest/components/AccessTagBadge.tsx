import type { AccessTag } from "@/modules/shared/types/api";

const STYLE_BY_TAG: Record<AccessTag, string> = {
  public: "bg-secondary-container/40 text-secondary border border-secondary/20",
  internal: "bg-primary-fixed text-on-primary-fixed border border-primary/20",
  confidential: "bg-error-container text-on-error-container border border-error/20",
};

export function AccessTagBadge({ tag }: { tag: AccessTag }) {
  return (
    <span
      className={`inline-flex items-center font-semibold uppercase tracking-wider text-[11px] px-2.5 py-0.5 rounded-full ${
        STYLE_BY_TAG[tag] || STYLE_BY_TAG.internal
      }`}
    >
      {tag}
    </span>
  );
}
