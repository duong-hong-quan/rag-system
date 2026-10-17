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
 *
 * Examples:
 * ```tsx
 * // Hide button completely if not permitted
 * <Can I="document:reindex">
 *   <button onClick={handleReindex}>Reindex</button>
 * </Can>
 *
 * // Render button as disabled with tooltip when not permitted
 * <Can I="document:delete" behavior="disabled" tooltip="Yêu cầu quyền Admin">
 *   <button onClick={handleDelete}>Delete</button>
 * </Can>
 * ```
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

  // behavior === "disabled"
  if (isValidElement(children)) {
    const childProps = children.props as Record<string, any>;
    return (
      <span
        className="inline-flex cursor-not-allowed opacity-50 pointer-events-none select-none"
        title={tooltip}
        aria-disabled="true"
      >
        {cloneElement(children as React.ReactElement<any>, {
          disabled: true,
          "aria-disabled": true,
          tabIndex: -1,
          className: `${childProps.className || ""} pointer-events-none`,
        })}
      </span>
    );
  }

  return (
    <span
      className="inline-flex cursor-not-allowed opacity-50 pointer-events-none select-none"
      title={tooltip}
      aria-disabled="true"
    >
      {children}
    </span>
  );
}
