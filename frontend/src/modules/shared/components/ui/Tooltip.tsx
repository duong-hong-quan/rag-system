import type { ReactNode } from "react";

interface TooltipProps {
  label: string;
  children: ReactNode;
}

export function Tooltip({ label, children }: TooltipProps) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap
          rounded-sm bg-fg-primary px-2 py-1 text-xs text-bg-surface opacity-0 transition-fast
          group-hover:opacity-100"
      >
        {label}
      </span>
    </span>
  );
}
