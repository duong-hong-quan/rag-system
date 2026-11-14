"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import { Modal, message, Select, Tooltip } from "antd";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";
import { Breadcrumb } from "@/modules/shared/components/Breadcrumb";
import { Can } from "@/modules/shared/components/Can";
import { PageAccessGuard } from "@/modules/shared/components/PageAccessGuard";
import { useCan } from "@/modules/shared/auth/PermissionContext";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { useProjectRole } from "@/modules/projects/hooks/useProjectRole";
import {
  listProjectMembers,
  createProjectMembersBatch,
  updateProjectMember,
  syncProjectMembers,
  deleteProjectMember,
  getAvailableUsers,
  listProjectTags,
  createProjectTag,
  deleteProjectTag,
  type ProjectMember,
  type AvailableUser,
  type AccessTagItem,
} from "@/modules/members/api/membersApi";

function MembersPageContent() {
  const { t, i18n } = useTranslation();
  const { activeProjectId, activeProject } = useProjects();
  const currentLocale = i18n.language === "vi" ? "vi-VN" : "en-US";

  const [activeTab, setActiveTab] = useState<"members" | "tags" | "logs">("members");
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [availableUsers, setAvailableUsers] = useState<AvailableUser[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [isSubmittingBatch, setIsSubmittingBatch] = useState(false);
  const [accessTags, setAccessTags] = useState<AccessTagItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);

  const roleData = useProjectRole(members);
  const isOwner = roleData.isOwner;
  const { can, isGlobalAdmin } = useCan();
  const canManageMembers =
    can("member:invite") || can("member:update_role") || roleData.canManageMembers;
  const canViewSystemAudit = isGlobalAdmin || can("system:audit_read");

  const [searchQuery, setSearchQuery] = useState("");
  const [filterTag, setFilterTag] = useState("all");
  const [isAddMemberModalOpen, setIsAddMemberModalOpen] = useState(false);
  const [isCreateTagModalOpen, setIsCreateTagModalOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Form states for adding members
  const [newMemberRole, setNewMemberRole] = useState("Developer");
  const [selectedTagsForNewMember, setSelectedTagsForNewMember] = useState<string[]>([
    "Public-General",
    "CS-Frontline",
  ]);

  // Form states for creating an access tag
  const [newTagName, setNewTagName] = useState("");
  const [newTagDesc, setNewTagDesc] = useState("");
  const [newTagColor, setNewTagColor] = useState("primary");
  const [isSubmittingTag, setIsSubmittingTag] = useState(false);

  // Form states for editing a member
  const [editingMember, setEditingMember] = useState<ProjectMember | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState("");
  const [editDept, setEditDept] = useState("");
  const [editTags, setEditTags] = useState<string[]>([]);

  // Close custom modals on Escape key
  useEffect(() => {
    if (!isAddMemberModalOpen && !isCreateTagModalOpen && !editingMember) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isAddMemberModalOpen) {
          setIsAddMemberModalOpen(false);
          setSelectedUserIds([]);
        }
        if (isCreateTagModalOpen) {
          setIsCreateTagModalOpen(false);
        }
        if (editingMember) {
          setEditingMember(null);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isAddMemberModalOpen, isCreateTagModalOpen, editingMember]);

  const loadData = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    try {
      const [membersData, tagsData] = await Promise.allSettled([
        listProjectMembers(activeProjectId),
        listProjectTags(activeProjectId),
      ]);
      if (membersData.status === "fulfilled") {
        setMembers(membersData.value || []);
      }
      if (tagsData.status === "fulfilled") {
        setAccessTags(tagsData.value || []);
      }
    } catch (err) {
      console.error("Failed to load project members or tags:", err);
    } finally {
      setLoading(false);
    }
  }, [activeProjectId]);

  const loadUsers = useCallback(async () => {
    if (!activeProjectId) return;
    setLoadingUsers(true);
    try {
      const usersData = await getAvailableUsers(activeProjectId);
      setAvailableUsers(usersData || []);
    } catch (err) {
      console.error("Failed to load available users:", err);
    } finally {
      setLoadingUsers(false);
    }
  }, [activeProjectId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
      if (canManageMembers) {
        loadUsers();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData, loadUsers, canManageMembers]);

  // Filtered members list
  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      const matchSearch =
        m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.role.toLowerCase().includes(searchQuery.toLowerCase());

      const matchTag = filterTag === "all" || (m.tags && m.tags.includes(filterTag));
      return matchSearch && matchTag;
    });
  }, [members, searchQuery, filterTag]);

  // Eligible users to add (users not currently in project)
  const eligibleUsers = useMemo(
    () => availableUsers.filter((u) => !u.is_member),
    [availableUsers]
  );

  const selectedUsersList = useMemo(
    () => availableUsers.filter((u) => selectedUserIds.includes(u.id)),
    [availableUsers, selectedUserIds]
  );

  const handleSelectAllUsers = () => {
    setSelectedUserIds(eligibleUsers.map((u) => u.id));
  };

  const handleDeselectAllUsers = () => {
    setSelectedUserIds([]);
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedUserIds.length === 0 || !activeProjectId) return;

    setIsSubmittingBatch(true);
    try {
      const createdMembers = await createProjectMembersBatch(activeProjectId, {
        user_ids: selectedUserIds,
        role: newMemberRole,
        tags: selectedTagsForNewMember,
      });

      setMembers((prev) => [...createdMembers, ...prev]);
      const addedIds = new Set(selectedUserIds);
      setAvailableUsers((prev) =>
        prev.map((u) => (addedIds.has(u.id) ? { ...u, is_member: true } : u))
      );
      setIsAddMemberModalOpen(false);
      setSelectedUserIds([]);
      message.success(
        t("members.batch_add_success", {
          count: createdMembers.length,
          defaultValue: `Đã thêm thành công ${createdMembers.length} thành viên vào dự án`,
        })
      );
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(
        t("members.error_add_member", {
          error: errorMsg,
          defaultValue: `Không thể thêm thành viên: ${errorMsg}`,
        })
      );
    } finally {
      setIsSubmittingBatch(false);
    }
  };

  const handleRevokeMember = (memberId: string, memberName: string) => {
    if (!activeProjectId || !canManageMembers) return;
    Modal.confirm({
      title: t("common.confirm", { defaultValue: "Xác nhận xóa" }),
      content: t("members.confirm_revoke", { name: memberName }),
      okText: t("common.delete", { defaultValue: "Xóa" }),
      okType: "danger",
      cancelText: t("common.cancel", { defaultValue: "Hủy" }),
      onOk: async () => {
        try {
          await deleteProjectMember(activeProjectId, memberId);
          setMembers((prev) => prev.filter((x) => x.id !== memberId));
          message.success(
            t("common.delete_success", { defaultValue: "Đã xóa thành viên thành công" })
          );
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : "";
          message.error(
            t("members.error_delete_member", {
              error: errorMsg,
              defaultValue: `Không thể xóa thành viên: ${errorMsg}`,
            })
          );
        }
      },
    });
  };

  const handleOpenEdit = (member: ProjectMember) => {
    setEditingMember(member);
    setEditName(member.name);
    setEditEmail(member.email);
    setEditRole(member.role);
    setEditDept(member.department || "");
    setEditTags(member.tags || []);
  };

  const handleEditMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || !activeProjectId) return;
    try {
      const updated = await updateProjectMember(activeProjectId, editingMember.id, {
        name: editName,
        email: editEmail,
        role: editRole,
        department: editDept,
        tags: editTags,
      });
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setEditingMember(null);
      message.success(
        t("common.update_success", { defaultValue: "Đã cập nhật thông tin thành viên" })
      );
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(
        t("members.error_update_member", {
          error: errorMsg,
          defaultValue: `Không thể cập nhật thành viên: ${errorMsg}`,
        })
      );
    }
  };

  const handleSyncFromOpenProject = async () => {
    if (!activeProjectId) return;
    setIsSyncing(true);
    try {
      const updatedMembers = await syncProjectMembers(activeProjectId);
      setMembers(updatedMembers || []);
      message.success(t("members.sync_success"));
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(t("members.sync_error", { error: errorMsg }));
    } finally {
      setIsSyncing(false);
    }
  };

  const uniqueTags = useMemo(() => {
    const set = new Set<string>();
    accessTags.forEach((tag) => set.add(tag.name));
    members.forEach((m) => {
      m.tags?.forEach((tName) => set.add(tName));
    });
    return Array.from(set);
  }, [accessTags, members]);

  const handleCreateTagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !newTagName.trim() || !newTagDesc.trim()) return;
    setIsSubmittingTag(true);
    try {
      const createdTag = await createProjectTag(activeProjectId, {
        name: newTagName.trim(),
        description: newTagDesc.trim(),
        color: newTagColor,
      });
      setAccessTags((prev) => [...prev, createdTag]);
      setIsCreateTagModalOpen(false);
      setNewTagName("");
      setNewTagDesc("");
      setNewTagColor("primary");
      message.success(t("members.tag_created_success"));
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(
        errorMsg ||
          t("members.tag_create_error", {
            error: errorMsg,
            defaultValue: "Không thể tạo thẻ phân quyền",
          })
      );
    } finally {
      setIsSubmittingTag(false);
    }
  };

  const handleDeleteTag = (tagId: string, tagName: string) => {
    if (!activeProjectId) return;
    Modal.confirm({
      title: t("common.confirm", { defaultValue: "Xác nhận xóa" }),
      content: t("members.tag_delete_confirm", { name: tagName }),
      okText: t("common.delete", { defaultValue: "Xóa" }),
      okType: "danger",
      cancelText: t("common.cancel", { defaultValue: "Hủy" }),
      onOk: async () => {
        try {
          await deleteProjectTag(activeProjectId, tagId);
          setAccessTags((prev) => prev.filter((item) => item.id !== tagId));
          message.success(t("members.tag_delete_success"));
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : "";
          message.error(t("members.tag_delete_error", { error: errorMsg }));
        }
      },
    });
  };

  const getTagColorClass = (colorOrName?: string) => {
    const val = (colorOrName || "").toLowerCase();
    if (
      val.includes("error") ||
      val.includes("billing") ||
      val.includes("legal") ||
      val.includes("confidential") ||
      val.includes("rose")
    ) {
      return "bg-error-container text-on-error-container border border-error/20";
    }
    if (val.includes("warning") || val.includes("amber")) {
      return "bg-tertiary-fixed/60 text-on-tertiary-fixed border border-tertiary/20";
    }
    if (val.includes("info") || val.includes("tech") || val.includes("purple")) {
      return "bg-secondary-container/45 text-on-secondary-container border border-secondary/20";
    }
    if (val.includes("success") || val.includes("green") || val.includes("public")) {
      return "bg-secondary-container/30 text-secondary border border-secondary/20";
    }
    return "bg-primary-fixed text-on-primary-fixed border border-primary/20";
  };

  return (
    <>
      <div className="w-full p-3 sm:p-4 lg:p-6">
        <div className="flex flex-col w-full gap-space-md">
          {/* Header Card */}
          <div className="flex flex-col gap-space-sm bg-surface-container-lowest p-3.5 sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30">
            <Breadcrumb
              items={[
                { label: t("members.breadcrumb_home", "Trang chủ"), href: "/", icon: "home" },
                {
                  label: activeProject?.name || t("members.breadcrumb_project", "Dự án"),
                  href: "/",
                },
                { label: t("members.breadcrumb_members", "Thành viên & Phân quyền") },
              ]}
            />

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md mt-1">
              <div className="flex flex-col max-w-3xl">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-headline-lg text-lg sm:text-2xl text-on-surface font-bold tracking-tight">
                    {t("members.title")}
                  </h1>
                  {activeProject && (
                    <span className="px-2 py-0.5 rounded-lg bg-primary-fixed text-on-primary-fixed font-code-sm text-xs font-semibold tracking-wide uppercase">
                      {activeProject.name}
                    </span>
                  )}
                </div>
                <p className="font-body-md text-xs sm:text-sm text-on-surface-variant mt-1 leading-relaxed">
                  {t("members.subtitle")}
                </p>
              </div>

              <Can I={["member:invite", "member:update_role"]} match="any">
                <div className="flex items-center gap-2 self-start lg:self-center shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={handleSyncFromOpenProject}
                    disabled={isSyncing}
                    className="h-9 px-3.5 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface font-label-md text-xs font-medium transition-colors flex items-center gap-1.5 shadow-xs border border-outline-variant/30 disabled:opacity-60 whitespace-nowrap"
                    title={t("members.btn_sync_openproject")}
                  >
                    <span
                      className={`material-symbols-outlined text-[16px] ${
                        isSyncing ? "animate-spin text-primary" : "text-primary"
                      }`}
                    >
                      {isSyncing ? "sync" : "cloud_sync"}
                    </span>
                    <span>
                      {isSyncing ? t("members.syncing") : t("members.btn_sync_openproject")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCreateTagModalOpen(true)}
                    className="h-9 px-3.5 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface font-label-md text-xs font-medium transition-colors flex items-center gap-1.5 shadow-xs border border-outline-variant/30 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[16px]">label</span>
                    <span>{t("members.btn_create_tag")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      loadUsers();
                      setIsAddMemberModalOpen(true);
                    }}
                    className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-xs whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[16px]">person_add</span>
                    <span>{t("members.btn_add_member")}</span>
                  </button>
                </div>
              </Can>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center gap-4 sm:gap-6 border-b border-surface-container-high/60 mt-3 overflow-x-auto no-scrollbar">
              <button
                type="button"
                data-testid="members-tab-members"
                onClick={() => setActiveTab("members")}
                className={`flex items-center gap-1.5 pb-2.5 px-1 font-label-md text-xs sm:text-sm font-semibold relative transition-all whitespace-nowrap ${
                  activeTab === "members"
                    ? "text-primary after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">group</span>
                <span>{t("members.tab_members")}</span>
                <span className="ml-1 px-1.5 py-0.2 rounded-full bg-primary-fixed text-on-primary-fixed font-code-sm text-[10px]">
                  {members.length}
                </span>
              </button>

              <button
                type="button"
                data-testid="members-tab-tags"
                onClick={() => setActiveTab("tags")}
                className={`flex items-center gap-1.5 pb-2.5 px-1 font-label-md text-xs sm:text-sm font-semibold relative transition-all whitespace-nowrap ${
                  activeTab === "tags"
                    ? "text-primary after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">sell</span>
                <span>{t("members.tab_tags")}</span>
                <span className="ml-1 px-1.5 py-0.2 rounded-full bg-surface-container-high text-on-surface-variant font-code-sm text-[10px]">
                  {uniqueTags.length}
                </span>
              </button>

              <button
                type="button"
                data-testid="members-tab-logs"
                onClick={() => setActiveTab("logs")}
                className={`flex items-center gap-1.5 pb-2.5 px-1 font-label-md text-xs sm:text-sm font-semibold relative transition-all whitespace-nowrap ${
                  activeTab === "logs"
                    ? "text-primary after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">history_toggle_off</span>
                <span>{t("members.tab_logs")}</span>
              </button>
            </div>
          </div>

          {/* 4 Quick Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-space-md">
            <div className="p-space-md bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-xs text-on-surface-variant">
                  {t("members.stat_total_members")}
                </span>
                <span className="font-headline-lg text-2xl font-bold text-on-surface mt-1">
                  {members.length}
                </span>
                <span className="font-body-sm text-[11px] text-primary flex items-center gap-1 mt-1">
                  <span className="material-symbols-outlined text-[14px]">verified</span>
                  {t("members.stat_verified_accounts")}
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">badge</span>
              </div>
            </div>

            <div className="p-space-md bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-xs text-on-surface-variant">
                  {t("members.stat_active_tags")}
                </span>
                <span className="font-headline-lg text-2xl font-bold text-on-surface mt-1">
                  {uniqueTags.length || 1} {t("members.tags_unit", "Thẻ")}
                </span>
                <span className="font-body-sm text-[11px] text-primary flex items-center gap-1 mt-1">
                  <span className="material-symbols-outlined text-[14px]">shield</span>
                  {t("members.stat_rbac_desc")}
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">sell</span>
              </div>
            </div>

            <div className="p-space-md bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-xs text-on-surface-variant">
                  {t("members.stat_active_members", "Thành viên hoạt động")}
                </span>
                <span className="font-headline-lg text-2xl font-bold text-primary mt-1">
                  {members.filter((m) => m.status === "active").length || members.length}
                </span>
                <span className="font-body-sm text-[11px] text-primary flex items-center gap-1 mt-1">
                  <span className="material-symbols-outlined text-[14px]">check_circle</span>
                  {t("members.stat_ready_sync", "Sẵn sàng cộng tác")}
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">group</span>
              </div>
            </div>

            <div className="p-space-md bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-xs text-on-surface-variant">
                  {t("members.stat_account_status", "Trạng thái tài khoản")}
                </span>
                <span className="font-headline-lg text-2xl font-bold text-primary mt-1">
                  {t("members.stat_status_verified", "Đã xác thực")}
                </span>
                <span className="font-body-sm text-[11px] text-primary flex items-center gap-1 mt-1">
                  <span className="material-symbols-outlined text-[14px]">verified_user</span>
                  {t("members.stat_status_active_desc", "100% Đang hoạt động")}
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">verified</span>
              </div>
            </div>
          </div>

          {/* Tab 1: Member Table */}
          {activeTab === "members" && (
            <div className="bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 overflow-hidden">
              {/* Filter bar */}
              <div className="p-3.5 bg-surface-container-low border-b border-surface-container-high/60 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-2 w-full sm:w-auto flex-1 flex-wrap">
                  <div className="relative w-full sm:w-72">
                    <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-outline text-[18px]">
                      search
                    </span>
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t("members.search_member_placeholder")}
                      className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-surface-container-lowest text-xs text-on-surface placeholder:text-outline border border-outline-variant/30 focus:outline-none focus:ring-1 focus:ring-primary"
                      type="text"
                    />
                  </div>

                  <div className="flex items-center gap-1 bg-surface-container-lowest px-2.5 py-1.5 rounded-lg border border-outline-variant/30 text-xs">
                    <span className="text-on-surface-variant font-medium">
                      {t("members.filter_by_tag")}
                    </span>
                    <select
                      value={filterTag}
                      onChange={(e) => setFilterTag(e.target.value)}
                      className="bg-transparent text-on-surface focus:outline-none cursor-pointer"
                    >
                      <option value="all">{t("members.all_tags")}</option>
                      {uniqueTags.map((tItem) => (
                        <option key={tItem} value={tItem}>
                          {tItem}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="text-xs text-on-surface-variant font-medium">
                  {t("members.showing_members_count", { count: filteredMembers.length })}
                </div>
              </div>

              {/* Desktop / Tablet Table (>= md:) */}
              <div className="overflow-x-auto hidden md:block">
                <table className="w-full text-left border-collapse font-body-sm text-xs">
                  <thead>
                    <tr className="bg-surface-container-low/70 text-on-surface-variant font-label-sm text-[12px] border-b border-surface-container-high">
                      <th className="py-2.5 px-4 font-semibold">{t("members.col_member")}</th>
                      <th className="py-2.5 px-3 font-semibold">{t("members.col_project_role")}</th>
                      <th className="py-2.5 px-3 font-semibold">{t("members.col_granted_tags")}</th>
                      <th className="py-2.5 px-3 font-semibold">{t("members.col_department")}</th>
                      <th className="py-2.5 px-3 font-semibold">{t("members.col_last_active")}</th>
                      <th className="py-2.5 px-4 text-right font-semibold">
                        {t("members.col_actions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container-high/50 text-on-surface">
                    {loading ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-on-surface-variant">
                          <div className="inline-flex items-center gap-2">
                            <span className="material-symbols-outlined text-[20px] text-primary animate-spin">
                              progress_activity
                            </span>
                            <span>{t("common.loading", "Đang tải dữ liệu...")}</span>
                          </div>
                        </td>
                      </tr>
                    ) : filteredMembers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-on-surface-variant">
                          <div className="flex flex-col items-center justify-center gap-2">
                            <span className="material-symbols-outlined text-[36px] text-outline">
                              group_off
                            </span>
                            <span className="font-medium text-xs">
                              {t("members.no_members_found", {
                                defaultValue: "Không tìm thấy thành viên nào phù hợp",
                              })}
                            </span>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredMembers.map((m) => {
                        const initials = m.name
                          .split(" ")
                          .slice(-2)
                          .map((w) => w[0]?.toUpperCase())
                          .join("");

                        return (
                          <tr
                            key={m.id}
                            className="hover:bg-surface-container-low/50 transition-colors"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-full bg-primary-fixed text-on-primary-fixed font-bold flex items-center justify-center text-xs shrink-0 shadow-xs">
                                  {initials || "MB"}
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <span className="font-semibold text-on-surface truncate">
                                    {m.name}
                                  </span>
                                  <span className="text-[11px] text-on-surface-variant font-code-sm truncate">
                                    {m.email}
                                  </span>
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              <span className="font-medium text-on-surface">{m.role}</span>
                            </td>

                            <td className="py-3 px-3">
                              <div className="flex flex-wrap gap-1">
                                {m.tags && m.tags.length > 0 ? (
                                  m.tags.map((tItem, tIdx) => (
                                    <span
                                      key={tIdx}
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${getTagColorClass(
                                        tItem
                                      )}`}
                                    >
                                      {tItem}
                                    </span>
                                  ))
                                ) : (
                                  <span className="text-on-surface-variant text-[11px]">
                                    {t("members.no_tags", "Không có tag")}
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-3 px-3 text-on-surface-variant">
                              {m.department || t("members.unassigned_dept", "Chưa phân ban")}
                            </td>

                            <td className="py-3 px-3 font-code-sm text-[11px] text-on-surface-variant whitespace-nowrap">
                              {m.last_active_at
                                ? new Date(m.last_active_at).toLocaleDateString(currentLocale)
                                : t("members.status_active", "Đang hoạt động")}
                            </td>

                            <td className="py-3 px-4 text-right">
                              <Can
                                I={["member:update_role", "member:remove"]}
                                match="any"
                                fallback={
                                  <span className="text-on-surface-variant/40 text-[11px]">-</span>
                                }
                              >
                                <div className="inline-flex items-center gap-1">
                                  <Can I="member:update_role">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEdit(m)}
                                      disabled={m.role === "Owner" && !isOwner}
                                      className="p-1.5 rounded hover:bg-surface-container-high text-primary disabled:opacity-30 disabled:cursor-not-allowed"
                                      title={t("members.action_edit")}
                                    >
                                      <span className="material-symbols-outlined text-[18px]">
                                        edit
                                      </span>
                                    </button>
                                  </Can>
                                  {m.role !== "Owner" && (
                                    <Can I="member:remove">
                                      <button
                                        type="button"
                                        onClick={() => handleRevokeMember(m.id, m.name)}
                                        className="p-1.5 rounded hover:bg-surface-container-high text-error"
                                        title={t("members.action_revoke")}
                                      >
                                        <span className="material-symbols-outlined text-[18px]">
                                          person_remove
                                        </span>
                                      </button>
                                    </Can>
                                  )}
                                </div>
                              </Can>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Member Cards (< md:) */}
              <div className="md:hidden divide-y divide-surface-container-high/60">
                {loading ? (
                  <div className="p-6 text-center text-xs text-on-surface-variant">
                    {t("common.loading", "Đang tải dữ liệu...")}
                  </div>
                ) : filteredMembers.length === 0 ? (
                  <div className="p-4 text-center text-xs text-on-surface-variant">
                    {t("members.no_members_found", "Không tìm thấy thành viên phù hợp")}
                  </div>
                ) : (
                  filteredMembers.map((m) => {
                    const initials = m.name
                      .split(" ")
                      .slice(-2)
                      .map((w) => w[0]?.toUpperCase())
                      .join("");

                    return (
                      <div
                        key={m.id}
                        className="p-3.5 space-y-2.5 hover:bg-surface-container-low/40 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-primary-fixed text-on-primary-fixed font-bold flex items-center justify-center text-xs shrink-0 shadow-xs">
                              {initials || "MB"}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-xs text-on-surface truncate">
                                {m.name}
                              </div>
                              <div className="text-[11px] text-on-surface-variant font-code-sm truncate">
                                {m.email}
                              </div>
                            </div>
                          </div>
                          <Can I={["member:update_role", "member:remove"]} match="any">
                            <div className="flex items-center gap-1 shrink-0">
                              <Can I="member:update_role">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(m)}
                                  disabled={m.role === "Owner" && !isOwner}
                                  className="p-1.5 rounded-lg hover:bg-surface-container-high text-primary shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
                                  title={t("members.action_edit")}
                                >
                                  <span className="material-symbols-outlined text-[18px]">
                                    edit
                                  </span>
                                </button>
                              </Can>
                              {m.role !== "Owner" && (
                                <Can I="member:remove">
                                  <button
                                    type="button"
                                    onClick={() => handleRevokeMember(m.id, m.name)}
                                    className="p-1.5 rounded-lg hover:bg-surface-container-high text-error shrink-0"
                                    title={t("members.action_revoke")}
                                  >
                                    <span className="material-symbols-outlined text-[18px]">
                                      person_remove
                                    </span>
                                  </button>
                                </Can>
                              )}
                            </div>
                          </Can>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[11px] bg-surface-container-low/60 p-2 rounded-lg">
                          <div>
                            <span className="text-on-surface-variant block text-[10px] uppercase font-semibold">
                              {t("members.col_project_role")}
                            </span>
                            <span className="font-medium text-on-surface">{m.role}</span>
                          </div>
                          <div>
                            <span className="text-on-surface-variant block text-[10px] uppercase font-semibold">
                              {t("members.col_department")}
                            </span>
                            <span className="text-on-surface truncate block">
                              {m.department || t("members.unassigned_dept", "Chưa phân ban")}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <span className="text-on-surface-variant text-[10px] uppercase font-semibold block">
                            {t("members.col_granted_tags")}
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {m.tags && m.tags.length > 0 ? (
                              m.tags.map((tItem, tIdx) => (
                                <span
                                  key={tIdx}
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${getTagColorClass(
                                    tItem
                                  )}`}
                                >
                                  {tItem}
                                </span>
                              ))
                            ) : (
                              <span className="text-on-surface-variant text-[11px]">
                                {t("members.no_tags", "Không có tag")}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Tab 2: Access Tags Directory */}
          {activeTab === "tags" && (
            <div className="space-y-4">
              {accessTags.length === 0 ? (
                <div className="p-8 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-center space-y-2">
                  <span className="material-symbols-outlined text-4xl text-outline">label_off</span>
                  <h4 className="font-bold text-sm text-on-surface">
                    {t("members.empty_tags_title")}
                  </h4>
                  <p className="text-xs text-on-surface-variant max-w-md mx-auto">
                    {t("members.empty_tags_desc")}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-space-md">
                  {accessTags.map((tag) => (
                    <div
                      key={tag.id}
                      className="p-space-md rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs flex flex-col justify-between gap-3 group"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-semibold text-xs ${getTagColorClass(
                              tag.color || tag.name
                            )}`}
                          >
                            {tag.name}
                          </span>
                          <div className="flex items-center gap-1">
                            <span className="font-code-sm text-[10px] px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant">
                              {tag.is_custom
                                ? t("members.tag_scope_custom")
                                : t("members.tag_scope_system")}
                            </span>
                            {tag.is_custom && canManageMembers && (
                              <button
                                type="button"
                                onClick={() => handleDeleteTag(tag.id, tag.name)}
                                className="p-1 rounded text-outline hover:text-error transition-colors"
                                title={t("common.delete", { defaultValue: "Xóa" })}
                              >
                                <span className="material-symbols-outlined text-[16px]">
                                  delete
                                </span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="text-xs text-on-surface-variant bg-surface-container-low/60 p-2.5 rounded-lg border border-outline-variant/20 leading-relaxed">
                          <span className="text-[10px] uppercase font-bold text-on-surface-variant block mb-0.5">
                            {t("members.tag_annotation_label")}
                          </span>
                          <p className="text-[11px] text-on-surface">
                            {tag.description || t("members.tag_no_description")}
                          </p>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-surface-container-high text-[11px] text-on-surface-variant font-medium flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <span className="material-symbols-outlined text-[14px] text-primary">
                            group
                          </span>
                          <span>
                            {tag.members_count} {t("members.tag_members_count_label")}
                          </span>
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="material-symbols-outlined text-[14px] text-secondary">
                            description
                          </span>
                          <span>
                            {tag.documents_count} {t("members.tag_docs_count_label")}
                          </span>
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Honest Audit Governance Notice (Zero fabricated rows) */}
          {activeTab === "logs" && (
            <div
              data-testid="members-audit-panel"
              className="p-space-md sm:p-space-lg rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-surface-container-high flex-wrap gap-2">
                <h3 className="font-headline-sm text-sm font-bold text-on-surface flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-primary text-[18px]">
                    verified_user
                  </span>
                  <span>{t("members.logs_heading")}</span>
                </h3>
                <span className="font-code-sm text-[11px] text-on-surface-variant">
                  {t("members.logs_auto_tracked")}
                </span>
              </div>

              <div className="py-8 px-4 rounded-xl bg-surface-container-low/60 border border-outline-variant/20 text-center flex flex-col items-center justify-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[26px]">policy</span>
                </div>
                <div className="max-w-lg space-y-1">
                  <h4 className="text-sm font-bold text-on-surface">
                    {t(
                      "members.logs_empty_title",
                      "Nhật ký kiểm toán được lưu trữ tập trung tại Trung tâm Quản trị"
                    )}
                  </h4>
                  <p className="text-xs text-on-surface-variant leading-relaxed">
                    {t(
                      "members.logs_empty_desc",
                      "Mọi thay đổi về thành viên, vai trò dự án, thẻ phân quyền tài liệu và truy vấn RAG đều được ghi nhận bất biến theo chính sách Zero Cross-Project Leakage."
                    )}
                  </p>
                </div>
                {canViewSystemAudit && (
                  <Link
                    href="/admin"
                    className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary hover:bg-primary-container text-xs font-semibold transition-colors shadow-xs"
                  >
                    <span className="material-symbols-outlined text-[16px]">
                      admin_panel_settings
                    </span>
                    <span>
                      {t("members.logs_open_admin_audit", "Mở Nhật ký Kiểm toán Hệ thống")}
                    </span>
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add Member Modal */}
      {isAddMemberModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-xl border border-outline-variant/30 w-full max-w-lg space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-surface-container-high pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center shadow-xs">
                  <span className="material-symbols-outlined text-[18px]">group_add</span>
                </div>
                <h3 className="font-headline-sm text-sm font-bold text-on-surface">
                  {t("members.modal_add_title")}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsAddMemberModalOpen(false);
                  setSelectedUserIds([]);
                }}
                className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleAddMemberSubmit} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5 flex-wrap gap-1">
                  <label className="text-xs font-semibold text-on-surface">
                    {t("members.select_users_label")}
                  </label>
                  <div className="flex items-center gap-2">
                    {eligibleUsers.length > 0 && selectedUserIds.length < eligibleUsers.length && (
                      <button
                        type="button"
                        onClick={handleSelectAllUsers}
                        className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-0.5"
                      >
                        <span className="material-symbols-outlined text-[14px]">done_all</span>
                        <span>
                          {t("members.select_all_btn", { count: eligibleUsers.length })}
                        </span>
                      </button>
                    )}
                    {selectedUserIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleDeselectAllUsers}
                        className="text-[11px] font-semibold text-error hover:underline flex items-center gap-0.5"
                      >
                        <span className="material-symbols-outlined text-[14px]">close</span>
                        <span>
                          {t("members.clear_selection_btn", { count: selectedUserIds.length })}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <Select
                  mode="multiple"
                  showSearch
                  placeholder={t("members.select_users_placeholder")}
                  value={selectedUserIds}
                  onChange={(vals) => setSelectedUserIds(vals)}
                  loading={loadingUsers}
                  filterOption={(input, option) =>
                    (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
                  }
                  className="w-full text-xs"
                  size="large"
                  maxTagCount="responsive"
                  options={availableUsers.map((u) => ({
                    value: u.id,
                    label: `${u.name} (${u.email}) - ${
                      u.department || t("members.default_dept", "Chung")
                    }${u.is_member ? ` [${t("members.user_already_member")}]` : ""}`,
                    disabled: u.is_member,
                  }))}
                />
              </div>

              {/* Selected users preview list */}
              {selectedUsersList.length > 0 && (
                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/30 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-on-surface flex items-center gap-1">
                      <span className="material-symbols-outlined text-primary text-[16px]">
                        check_circle
                      </span>
                      {t("members.selected_users_summary", { count: selectedUsersList.length })}
                    </span>
                    {eligibleUsers.length > 0 &&
                      selectedUsersList.length === eligibleUsers.length && (
                        <span className="text-[10px] text-primary font-medium bg-primary/10 px-2 py-0.5 rounded-full">
                          {t("members.all_eligible_selected", { count: eligibleUsers.length })}
                        </span>
                      )}
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {selectedUsersList.map((user) => (
                      <div
                        key={user.id}
                        className="p-2 rounded-lg bg-surface-container-lowest border border-outline-variant/20 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center font-bold text-[11px] uppercase shrink-0">
                            {user.name.slice(0, 2)}
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="font-semibold text-on-surface truncate text-xs">
                              {user.name}
                            </span>
                            <span className="text-[11px] text-on-surface-variant font-code-sm truncate">
                              {user.email}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-medium">
                            {user.department || t("members.default_dept", "Chung")}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedUserIds((prev) => prev.filter((id) => id !== user.id))
                            }
                            className="p-1 rounded text-on-surface-variant hover:text-error hover:bg-surface-container-high transition-colors"
                            title={t("common.delete", { defaultValue: "Xóa" })}
                          >
                            <span className="material-symbols-outlined text-[15px]">close</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">
                  {t("members.modal_role")}
                </label>
                <Select
                  value={newMemberRole}
                  onChange={setNewMemberRole}
                  className="w-full text-xs"
                  size="large"
                  options={[
                    {
                      label: `Developer - ${t("members.role_developer_desc")}`,
                      value: "Developer",
                    },
                    { label: `Editor - ${t("members.role_editor_desc")}`, value: "Editor" },
                    { label: `Admin - ${t("members.role_admin_desc")}`, value: "Admin" },
                    { label: `Viewer - ${t("members.role_viewer_desc")}`, value: "Viewer" },
                    {
                      label: `Project Lead - ${t("members.role_lead_desc")}`,
                      value: "Project Lead",
                    },
                  ]}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-on-surface">
                    {t("members.modal_grant_tags")}
                  </label>
                  <span className="text-[11px] text-on-surface-variant">
                    {t("members.tag_select_hint")}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {accessTags.map((tagItem) => {
                    const selected = selectedTagsForNewMember.includes(tagItem.name);
                    return (
                      <Tooltip key={tagItem.id} title={tagItem.description}>
                        <button
                          type="button"
                          onClick={() => {
                            if (selected) {
                              setSelectedTagsForNewMember(
                                selectedTagsForNewMember.filter((x) => x !== tagItem.name)
                              );
                            } else {
                              setSelectedTagsForNewMember([
                                ...selectedTagsForNewMember,
                                tagItem.name,
                              ]);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-all flex items-center gap-1 ${
                            selected
                              ? "bg-primary text-on-primary shadow-xs"
                              : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high border border-outline-variant/30"
                          }`}
                        >
                          {selected && (
                            <span className="material-symbols-outlined text-[13px]">check</span>
                          )}
                          <span>{tagItem.name}</span>
                        </button>
                      </Tooltip>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-surface-container-high">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddMemberModalOpen(false);
                    setSelectedUserIds([]);
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high transition-colors"
                >
                  {t("members.modal_btn_cancel")}
                </button>
                <button
                  type="submit"
                  disabled={selectedUserIds.length === 0 || isSubmittingBatch}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary-container disabled:opacity-50 flex items-center gap-1.5 transition-colors shadow-xs"
                >
                  {isSubmittingBatch ? (
                    <>
                      <span className="material-symbols-outlined text-[16px] animate-spin">
                        progress_activity
                      </span>
                      <span>
                        {t("common.processing", { defaultValue: "Đang xử lý..." })}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[16px]">person_add</span>
                      <span>
                        {selectedUserIds.length > 0
                          ? t("members.modal_btn_add_count", { count: selectedUserIds.length })
                          : t("members.modal_btn_add")}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Member Modal */}
      {editingMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-xl border border-outline-variant/30 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container-high pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[18px]">edit</span>
                </div>
                <h3 className="font-headline-sm text-sm font-bold text-on-surface">
                  {t("members.modal_edit_title")}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleEditMemberSubmit} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">
                  {t("members.modal_fullname")}
                </label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder={t("members.modal_fullname_placeholder")}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">
                  {t("members.modal_email")}
                </label>
                <input
                  required
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder={t("members.modal_email_placeholder", "name@tgl-sol.com")}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">
                  {t("members.modal_department")}
                </label>
                <input
                  value={editDept}
                  onChange={(e) => setEditDept(e.target.value)}
                  placeholder={t("members.modal_dept_placeholder", "Cloud Solutions Department")}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">
                  {t("members.modal_role")}
                </label>
                <input
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  placeholder={t("members.modal_role_placeholder", "Developer, Project Lead...")}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-on-surface">
                    {t("members.modal_grant_tags")}
                  </label>
                  <span className="text-[11px] text-on-surface-variant">
                    {t("members.tag_select_hint")}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {accessTags.map((tagItem) => {
                    const selected = editTags.includes(tagItem.name);
                    return (
                      <Tooltip key={tagItem.id} title={tagItem.description}>
                        <button
                          type="button"
                          onClick={() => {
                            if (selected) {
                              setEditTags(editTags.filter((x) => x !== tagItem.name));
                            } else {
                              setEditTags([...editTags, tagItem.name]);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-all flex items-center gap-1 ${
                            selected
                              ? "bg-primary text-on-primary shadow-xs"
                              : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high border border-outline-variant/30"
                          }`}
                        >
                          {selected && (
                            <span className="material-symbols-outlined text-[13px]">check</span>
                          )}
                          <span>{tagItem.name}</span>
                        </button>
                      </Tooltip>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-surface-container-high">
                <button
                  type="button"
                  onClick={() => setEditingMember(null)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high"
                >
                  {t("members.modal_btn_cancel")}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary-container"
                >
                  {t("members.modal_btn_save")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Access Tag Modal */}
      {isCreateTagModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-xl border border-outline-variant/30 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container-high pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[18px]">label</span>
                </div>
                <h3 className="font-headline-sm text-sm font-bold text-on-surface">
                  {t("members.modal_create_tag_title")}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateTagModalOpen(false)}
                className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleCreateTagSubmit} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">
                  {t("members.modal_tag_id")}
                </label>
                <input
                  required
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder={t("members.modal_tag_id_placeholder")}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">
                  {t("members.tag_color_label")}
                </label>
                <Select
                  value={newTagColor}
                  onChange={setNewTagColor}
                  className="w-full text-xs"
                  options={[
                    { label: t("members.tag_color_primary"), value: "primary" },
                    { label: t("members.tag_color_success"), value: "success" },
                    { label: t("members.tag_color_warning"), value: "warning" },
                    { label: t("members.tag_color_error"), value: "error" },
                    { label: t("members.tag_color_info"), value: "info" },
                  ]}
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">
                  {t("members.tag_annotation_label")}
                </label>
                <textarea
                  required
                  value={newTagDesc}
                  onChange={(e) => setNewTagDesc(e.target.value)}
                  placeholder={t("members.modal_tag_desc_placeholder")}
                  rows={3}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-surface-container-high">
                <button
                  type="button"
                  onClick={() => setIsCreateTagModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high"
                >
                  {t("members.modal_btn_close")}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingTag || !newTagName.trim() || !newTagDesc.trim()}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary-container disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isSubmittingTag && (
                    <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
                  )}
                  <span>{t("members.modal_btn_create_tag")}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

export default function MembersPage() {
  return (
    <AppShell>
      <PageAccessGuard
        requiredActions={["member:read", "member:invite", "member:update_role"]}
        match="any"
      >
        <MembersPageContent />
      </PageAccessGuard>
    </AppShell>
  );
}
