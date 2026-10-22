"use client";

import Link from "next/link";
import type { ReactNode } from "react";

export interface BreadcrumbItem {
  label: string | ReactNode;
  href?: string;
  icon?: string;
}

export interface BreadcrumbProps {
  items: BreadcrumbItem[];
  separator?: "slash" | "chevron";
  className?: string;
}

export function Breadcrumb({
  items,
  separator = "slash",
  className = "",
}: BreadcrumbProps) {
  if (!items || items.length === 0) return null;

  return (
    <nav
      aria-label="Breadcrumb"
      className={`flex items-center gap-1.5 font-body-sm text-xs text-on-surface-variant overflow-hidden ${className}`}
    >
      <ol className="flex items-center gap-1.5 flex-wrap min-w-0">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={idx} className="flex items-center gap-1.5 min-w-0">
              {idx > 0 && (
                <span className="text-outline-variant/60 select-none shrink-0 inline-flex items-center">
                  {separator === "chevron" ? (
                    <span className="material-symbols-outlined text-[14px]">chevron_right</span>
                  ) : (
                    <span className="text-[11px] font-mono">/</span>
                  )}
                </span>
              )}
              {item.href && !isLast ? (
                <Link
                  href={item.href}
                  className="inline-flex items-center gap-1 hover:text-primary transition-colors truncate max-w-[180px] sm:max-w-[240px] group"
                  title={typeof item.label === "string" ? item.label : undefined}
                >
                  {item.icon && (
                    <span className="material-symbols-outlined text-[15px] shrink-0 text-on-surface-variant group-hover:text-primary transition-colors">
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </Link>
              ) : (
                <span
                  className={`inline-flex items-center gap-1 truncate max-w-[200px] sm:max-w-[280px] ${
                    isLast
                      ? "text-on-surface font-semibold"
                      : "text-on-surface-variant"
                  }`}
                  aria-current={isLast ? "page" : undefined}
                  title={typeof item.label === "string" ? item.label : undefined}
                >
                  {item.icon && (
                    <span className="material-symbols-outlined text-[15px] shrink-0 text-on-surface-variant">
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
