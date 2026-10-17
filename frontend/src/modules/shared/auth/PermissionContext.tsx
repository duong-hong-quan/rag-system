"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAppSelector } from "@/modules/shared/store/store";
import { getMyProjectPermissions } from "@/modules/projects/api/projectApi";
import {
  evaluatePermissions,
  type PermissionAction,
} from "./permissions";

interface PermissionContextValue {
  actions: string[];
  role: string;
  loading: boolean;
  isGlobalAdmin: boolean;
  projectId: string | null;
  can: (
    requiredActions: PermissionAction | PermissionAction[],
    match?: "all" | "any"
  ) => boolean;
  refresh: () => Promise<void>;
}

const PermissionContext = createContext<PermissionContextValue | null>(null);

export interface PermissionProviderProps {
  children: React.ReactNode;
  projectId?: string | null;
}

export function PermissionProvider({
  children,
  projectId: explicitProjectId,
}: PermissionProviderProps) {
  const user = useAppSelector((state) => state.auth.user);
  const reduxProjectId = useAppSelector((state) => state.project.activeProjectId);
  const targetProjectId = explicitProjectId !== undefined ? explicitProjectId : reduxProjectId;

  const [actions, setActions] = useState<string[]>([]);
  const [role, setRole] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);

  const isGlobalAdmin = useMemo(() => {
    if (!user) return false;
    const r = user.role?.toLowerCase() || "";
    const email = user.email?.toLowerCase() || "";
    return (
      r === "super admin" ||
      r === "admin" ||
      r === "super_admin" ||
      email === "superadmin@tgl-sol.com" ||
      email === "admin@tgl-sol.com" ||
      email === "demo-admin"
    );
  }, [user]);

  const effectiveActions = useMemo(() => {
    if (isGlobalAdmin) return ["*"];
    return actions;
  }, [isGlobalAdmin, actions]);

  const effectiveRole = useMemo(() => {
    if (isGlobalAdmin) return user?.role || "super_admin";
    return role;
  }, [isGlobalAdmin, user, role]);

  const fetchPermissions = useCallback(async () => {
    if (!targetProjectId || !user || isGlobalAdmin) {
      return;
    }
    setLoading(true);
    try {
      const resp = await getMyProjectPermissions(targetProjectId);
      setActions(resp.actions);
      setRole(resp.role);
    } catch {
      setActions([]);
      setRole("");
    } finally {
      setLoading(false);
    }
  }, [user, isGlobalAdmin, targetProjectId]);

  useEffect(() => {
    if (!targetProjectId || !user || isGlobalAdmin) {
      return;
    }

    let isMounted = true;
    const load = async () => {
      try {
        const resp = await getMyProjectPermissions(targetProjectId);
        if (isMounted) {
          setActions(resp.actions);
          setRole(resp.role);
        }
      } catch {
        if (isMounted) {
          setActions([]);
          setRole("");
        }
      }
    };

    void load();

    return () => {
      isMounted = false;
    };
  }, [targetProjectId, user, isGlobalAdmin]);

  const can = useCallback(
    (requiredActions: PermissionAction | PermissionAction[], match: "all" | "any" = "all") => {
      return evaluatePermissions(effectiveActions, requiredActions, { match, isGlobalAdmin });
    },
    [effectiveActions, isGlobalAdmin]
  );

  const value = useMemo<PermissionContextValue>(
    () => ({
      actions: effectiveActions,
      role: effectiveRole,
      loading,
      isGlobalAdmin,
      projectId: targetProjectId,
      can,
      refresh: fetchPermissions,
    }),
    [effectiveActions, effectiveRole, loading, isGlobalAdmin, targetProjectId, can, fetchPermissions]
  );

  return (
    <PermissionContext.Provider value={value}>
      {children}
    </PermissionContext.Provider>
  );
}

/**
 * Hook to evaluate permissions within the current project context.
 *
 * @example
 * const { can, isAllowed } = useCan("document:reindex");
 * if (!isAllowed) return null;
 */
export function useCan(
  requiredAction?: PermissionAction | PermissionAction[],
  options?: { match?: "all" | "any" }
) {
  const context = useContext(PermissionContext);

  if (!context) {
    // Graceful fallback outside provider
    const isAllowed = false;
    return {
      can: () => false,
      isAllowed,
      loading: false,
      isGlobalAdmin: false,
      role: "",
      actions: [],
      refresh: async () => {},
    };
  }

  const isAllowed = requiredAction
    ? context.can(requiredAction, options?.match)
    : true;

  return {
    ...context,
    isAllowed,
  };
}
