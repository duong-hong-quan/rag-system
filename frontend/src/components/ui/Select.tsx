import type { SelectHTMLAttributes } from "react";

export function Select({ className = "", ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`w-full rounded-md border border-black/10 bg-surface px-3 py-2 text-sm
        text-fg-primary focus:outline-none focus:ring-2 focus:ring-accent-subtle ${className}`}
      {...props}
    />
  );
}
