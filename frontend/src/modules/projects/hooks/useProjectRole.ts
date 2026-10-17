"use client";

import { useMemo } from "react";
import { useAppSelector } from "@/modules/shared/store/store";
import type { ProjectMember } from "@/modules/members/api/membersApi";

export function useProjectRole(members: ProjectMember[] = []) {
  const user = useAppSelector((state) => state.auth.user);
  const { activeProjectId, projects } = useAppSelector((state) => state.project);

  const activeProject = useMemo(() => {
    return projects.find((p) => p.id === activeProjectId) || null;
  }, [projects, activeProjectId]);

  const currentMember = useMemo(() => {
    if (!user || !user.email) return null;
    const userEmail = user.email.trim().toLowerCase();
    return members.find((m) => m.email.trim().toLowerCase() === userEmail) || null;
  }, [members, user]);

  const isGlobalAdmin = user?.role === "Admin" || user?.role === "Super Admin";

  const isOwner = useMemo(() => {
    if (isGlobalAdmin) return true;
    if (currentMember?.role === "Owner") return true;
    if (activeProject && (activeProject as any).created_by_email) {
      return (
        (activeProject as any).created_by_email.trim().toLowerCase() ===
        user?.email?.trim().toLowerCase()
      );
    }
    return false;
  }, [isGlobalAdmin, currentMember, activeProject, user]);

  const isAdmin = useMemo(() => {
    if (isGlobalAdmin || isOwner) return true;
    return currentMember?.role === "Admin";
  }, [isGlobalAdmin, isOwner, currentMember]);

  const isEditor = useMemo(() => {
    if (isAdmin) return true;
    const role = currentMember?.role;
    return role === "Member" || role === "Developer" || role === "Editor";
  }, [isAdmin, currentMember]);

  return {
    user,
    currentMember,
    role: currentMember?.role || (isGlobalAdmin ? "Admin" : "Viewer"),
    isGlobalAdmin,
    isOwner,
    isAdmin,
    isEditor,
    canManageMembers: isAdmin,
    canManageOpenProject: isAdmin,
    canDeleteDocuments: isAdmin,
    canUpload: isEditor,
    canReindex: isEditor,
    canDeleteProject: isGlobalAdmin || isOwner,
  };
}
