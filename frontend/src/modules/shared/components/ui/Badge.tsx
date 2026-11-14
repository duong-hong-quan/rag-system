import type { HTMLAttributes } from "react";

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: "neutral" | "accent" | "success" | "warning" | "danger";
}

const TONE_CLASSES: Record<NonNullable<BadgeProps["tone"]>, string> = {
  neutral: "bg-surface-container-high text-on-surface-variant",
  accent: "bg-primary-fixed text-on-primary-fixed font-semibold",
  success: "bg-secondary-container/40 text-secondary font-semibold",
  warning: "bg-tertiary-fixed/60 text-on-tertiary-fixed font-semibold",
  danger: "bg-error-container text-on-error-container font-semibold",
};

export function Badge({ tone = "neutral", className = "", ...props }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONE_CLASSES[tone]} ${className}`}
      {...props}
    />
  );
}
