"use client";

import React, { isValidElement, cloneElement, type ReactNode } from "react";
import { useCan } from "@/modules/shared/auth/PermissionContext";
import type { PermissionAction } from "@/modules/shared/auth/permissions";

export interface CanProps {
  /** The policy action or actions required (e.g., "document:reindex" or ["document:create", "document:delete"]) */
  I: PermissionAction | PermissionAction[];
  /** Matching strategy when multiple actions are supplied. Default is "all". */
  match?: "all" | "any";
  /** Rendering behavior when access is denied: "hide" (remove from DOM) or "disabled" (dim and deactivate). Default: "hide" */
  behavior?: "hide" | "disabled";
  /** Optional fallback node when behavior is "hide" and access is denied */
  fallback?: ReactNode;
  /** Optional tooltip message shown when behavior is "disabled" */
  tooltip?: string;
  /** Content to render */
  children: ReactNode;
}

/**
 * Declarative Permission Gate Component.
 */
export function Can({
  I,
  match = "all",
  behavior = "hide",
  fallback = null,
  tooltip,
  children,
}: CanProps) {
  const { isAllowed } = useCan(I, { match });

  if (isAllowed) {
    return <>{children}</>;
  }

  if (behavior === "hide") {
    return <>{fallback}</>;
  }

  // behavior === "disabled": keep pointer events on outer wrapper so cursor-not-allowed and title tooltip work
  if (isValidElement(children)) {
    const childProps = children.props as Record<string, unknown>;
    const existingClassName = typeof childProps.className === "string" ? childProps.className : "";
    return (
      <span
        className="inline-flex cursor-not-allowed opacity-50 select-none"
        title={tooltip}
        aria-disabled="true"
      >
        <span className="inline-flex pointer-events-none">
          {cloneElement(children as React.ReactElement<Record<string, unknown>>, {
            disabled: true,
            "aria-disabled": true,
            tabIndex: -1,
            onClick: undefined,
            className: `${existingClassName} pointer-events-none`.trim(),
          })}
        </span>
      </span>
    );
  }

  return (
    <span
      className="inline-flex cursor-not-allowed opacity-50 select-none"
      title={tooltip}
      aria-disabled="true"
    >
      <span className="inline-flex pointer-events-none">{children}</span>
    </span>
  );
}
