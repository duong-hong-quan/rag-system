import type { HTMLAttributes } from "react";

export function Card({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-lg bg-surface shadow-sm border border-black/5 p-4 ${className}`}
      {...props}
    />
  );
}
