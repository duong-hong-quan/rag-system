import type { TextareaHTMLAttributes } from "react";

export function Textarea({ className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`w-full resize-none rounded-md border border-black/10 bg-surface px-3 py-2 text-sm
        text-fg-primary placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent-subtle
        ${className}`}
      {...props}
    />
  );
}
