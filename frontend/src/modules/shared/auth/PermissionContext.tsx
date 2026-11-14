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
  const projectsInitialized = useAppSelector((state) => state.project.initialized);
  const targetProjectId = explicitProjectId !== undefined ? explicitProjectId : reduxProjectId;

  const [actions, setActions] = useState<string[]>([]);
  const [role, setRole] = useState<string>("");
  const [loadedProjectId, setLoadedProjectId] = useState<string | null>(null);
  const [fetching, setFetching] = useState<boolean>(false);

  const isGlobalAdmin = useMemo(() => {
    if (!user) return false;
    const r = user.role?.toLowerCase() || "";
    const email = user.email?.toLowerCase() || "";
    return (
      r === "super admin" ||
      r === "admin" ||
      r === "super_admin" ||
      r === "system_admin" ||
      email === "superadmin@tgl-sol.com" ||
      email === "admin@tgl-sol.com" ||
      email === "demo-admin"
    );
  }, [user]);

  const effectiveActions = useMemo(() => {
    if (isGlobalAdmin) return ["*"];
    if (!targetProjectId || loadedProjectId !== targetProjectId) return [];
    return actions;
  }, [isGlobalAdmin, targetProjectId, loadedProjectId, actions]);

  const effectiveRole = useMemo(() => {
    if (isGlobalAdmin) return user?.role || "super_admin";
    if (!targetProjectId || loadedProjectId !== targetProjectId) return user?.role || "";
    return role || user?.role || "";
  }, [isGlobalAdmin, targetProjectId, loadedProjectId, user, role]);

  const effectiveLoading = useMemo(() => {
    if (!user || isGlobalAdmin) return false;
    if (!projectsInitialized && !targetProjectId) return true;
    if (!targetProjectId) return false;
    return fetching || loadedProjectId !== targetProjectId;
  }, [user, isGlobalAdmin, projectsInitialized, targetProjectId, fetching, loadedProjectId]);

  const fetchPermissions = useCallback(async () => {
    if (!targetProjectId || !user || isGlobalAdmin) {
      return;
    }
    setFetching(true);
    try {
      const resp = await getMyProjectPermissions(targetProjectId);
      setActions(resp.actions);
      setRole(resp.role);
      setLoadedProjectId(targetProjectId);
    } catch {
      setActions([]);
      setRole("");
      setLoadedProjectId(targetProjectId);
    } finally {
      setFetching(false);
    }
  }, [user, isGlobalAdmin, targetProjectId]);

  useEffect(() => {
    if (!targetProjectId || !user || isGlobalAdmin) {
      return;
    }

    let isMounted = true;

    const load = async () => {
      await Promise.resolve();
      if (!isMounted) return;
      setFetching(true);
      try {
        const resp = await getMyProjectPermissions(targetProjectId);
        if (isMounted) {
          setActions(resp.actions);
          setRole(resp.role);
          setLoadedProjectId(targetProjectId);
        }
      } catch {
        if (isMounted) {
          setActions([]);
          setRole("");
          setLoadedProjectId(targetProjectId);
        }
      } finally {
        if (isMounted) {
          setFetching(false);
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
      loading: effectiveLoading,
      isGlobalAdmin,
      projectId: targetProjectId,
      can,
      refresh: fetchPermissions,
    }),
    [effectiveActions, effectiveRole, effectiveLoading, isGlobalAdmin, targetProjectId, can, fetchPermissions]
  );

  return (
    <PermissionContext.Provider value={value}>
      {children}
    </PermissionContext.Provider>
  );
}

/**
 * Hook to evaluate permissions within the current project context.
 */
export function useCan(
  requiredAction?: PermissionAction | PermissionAction[],
  options?: { match?: "all" | "any" }
) {
  const context = useContext(PermissionContext);

  if (!context) {
    return {
      can: () => false,
      isAllowed: false,
      loading: false,
      isGlobalAdmin: false,
      role: "",
      actions: [],
      projectId: null,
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
