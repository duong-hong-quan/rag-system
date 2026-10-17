"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import { AppShell } from "@/modules/shared/components/AppShell";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import {
  listProjectMembers,
  createProjectMember,
  updateProjectMember,
  syncProjectMembers,
  deleteProjectMember,
  type ProjectMember,
} from "@/modules/members/api/membersApi";
import { useProjectRole } from "@/modules/projects/hooks/useProjectRole";
import { Can } from "@/modules/shared/components/Can";
import { useCan } from "@/modules/shared/auth/PermissionContext";
import { useTranslation } from "react-i18next";
import { Modal, message } from "antd";

export default function MembersPage() {
  const { t } = useTranslation();
  const { activeProjectId, activeProject } = useProjects();
  const [activeTab, setActiveTab] = useState<"members" | "tags" | "logs">("members");
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const roleData = useProjectRole(members);
  const { can } = useCan();
  const canManageMembers = can("member:invite") || can("member:update_role") || roleData.canManageMembers;
  const isOwner = roleData.isOwner;
  const user = roleData.user;
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTag, setFilterTag] = useState("all");
  const [isAddMemberModalOpen, setIsAddMemberModalOpen] = useState(false);
  const [isCreateTagModalOpen, setIsCreateTagModalOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Form states for adding a member
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [newMemberRole, setNewMemberRole] = useState("Developer");
  const [newMemberDept, setNewMemberDept] = useState("Cloud Solutions Department");
  const [selectedTagsForNewMember, setSelectedTagsForNewMember] = useState<string[]>([
    "Public-General",
    "CS-Frontline",
  ]);

  // Form states for editing a member
  const [editingMember, setEditingMember] = useState<ProjectMember | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState("");
  const [editDept, setEditDept] = useState("");
  const [editTags, setEditTags] = useState<string[]>([]);

  const loadMembers = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    try {
      const data = await listProjectMembers(activeProjectId);
      setMembers(data || []);
    } catch (err) {
      console.error("Failed to load project members:", err);
    } finally {
      setLoading(false);
    }
  }, [activeProjectId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadMembers();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadMembers]);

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

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberName.trim() || !newMemberEmail.trim() || !activeProjectId) return;

    try {
      const created = await createProjectMember(activeProjectId, {
        name: newMemberName,
        email: newMemberEmail,
        role: newMemberRole,
        department: newMemberDept,
        tags: selectedTagsForNewMember,
      });

      setMembers((prev) => [created, ...prev]);
      setIsAddMemberModalOpen(false);
      setNewMemberName("");
      setNewMemberEmail("");
      message.success(t("common.create_success", { defaultValue: "Đã thêm thành viên mới thành công" }));
    } catch (err: any) {
      message.error(t("members.error_add_member", { error: err.message, defaultValue: `Không thể thêm thành viên: ${err.message}` }));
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
          message.success(t("common.delete_success", { defaultValue: "Đã xóa thành viên thành công" }));
        } catch (err: any) {
          message.error(t("members.error_delete_member", { error: err.message, defaultValue: `Không thể xóa thành viên: ${err.message}` }));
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
      message.success(t("common.update_success", { defaultValue: "Đã cập nhật thông tin thành viên" }));
    } catch (err: any) {
      message.error(t("members.error_update_member", { error: err.message, defaultValue: `Không thể cập nhật thành viên: ${err.message}` }));
    }
  };

  const handleSyncFromOpenProject = async () => {
    if (!activeProjectId) return;
    setIsSyncing(true);
    try {
      const updatedMembers = await syncProjectMembers(activeProjectId);
      setMembers(updatedMembers || []);
      message.success(t("members.sync_success"));
    } catch (err: any) {
      message.error(t("members.sync_error", { error: err.message }));
    } finally {
      setIsSyncing(false);
    }
  };

  const uniqueTags = useMemo(() => {
    const set = new Set<string>();
    members.forEach((m) => {
      m.tags?.forEach((tName) => set.add(tName));
    });
    return Array.from(set);
  }, [members]);

  const getTagColorClass = (tName: string) => {
    if (tName.includes("Billing") || tName.includes("Legal") || tName.includes("Confidential")) {
      return "bg-error-container text-on-error-container";
    }
    if (tName.includes("Tech")) {
      return "bg-tertiary-fixed text-on-tertiary-fixed";
    }
    return "bg-primary-fixed text-on-primary-fixed";
  };

  return (
    <AppShell>
      <div className="w-full p-3 sm:p-4 lg:p-6">
        <div className="flex flex-col w-full gap-space-md">
          {/* Header Card */}
          <div className="flex flex-col gap-space-sm bg-surface-container-lowest p-3.5 sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30">
            <div className="flex items-center gap-space-xs font-body-sm text-xs text-on-surface-variant">
              <span className="hover:text-primary cursor-pointer transition-colors">{t("members.breadcrumb_home")}</span>
              <span className="text-outline-variant">/</span>
              <span className="hover:text-primary cursor-pointer transition-colors">{t("members.breadcrumb_project")}</span>
              <span className="text-outline-variant">/</span>
              <span className="text-on-surface font-medium">{t("members.breadcrumb_members")}</span>
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md mt-1">
              <div className="flex flex-col max-w-3xl">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-headline-lg text-lg sm:text-2xl text-on-surface font-bold tracking-tight">
                    {t("members.title")}
                  </h1>
                  <span className="px-2 py-0.5 rounded-lg bg-primary-fixed text-on-primary-fixed font-code-sm text-xs font-semibold tracking-wide uppercase">
                    {activeProject?.name || "CS-RAG-01"}
                  </span>
                </div>
                <p className="font-body-md text-xs sm:text-sm text-on-surface-variant mt-1 leading-relaxed">
                  {t("members.subtitle")}
                </p>
              </div>

              <Can I={["member:invite", "member:update_role"]} match="any">
                <div className="flex items-center gap-2 self-start lg:self-center shrink-0 flex-wrap">
                  <button
                    onClick={handleSyncFromOpenProject}
                    disabled={isSyncing}
                    className="h-9 px-3.5 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface font-label-md text-xs font-medium transition-colors flex items-center gap-1.5 shadow-xs border border-outline-variant/30 disabled:opacity-60"
                    title={t("members.btn_sync_openproject")}
                  >
                    <span className={`material-symbols-outlined text-[16px] ${isSyncing ? "animate-spin text-primary" : "text-primary"}`}>
                      {isSyncing ? "sync" : "cloud_sync"}
                    </span>
                    <span>{isSyncing ? t("members.syncing") : t("members.btn_sync_openproject")}</span>
                  </button>
                  <button
                    onClick={() => setIsCreateTagModalOpen(true)}
                    className="h-9 px-3.5 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface font-label-md text-xs font-medium transition-colors flex items-center gap-1.5 shadow-xs border border-outline-variant/30"
                  >
                    <span className="material-symbols-outlined text-[16px]">label</span>
                    <span>{t("members.btn_create_tag")}</span>
                  </button>
                  <button
                    onClick={() => setIsAddMemberModalOpen(true)}
                    className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-xs"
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
                <span className="font-label-sm text-xs text-on-surface-variant">{t("members.stat_total_members")}</span>
                <span className="font-headline-lg text-2xl font-bold text-on-surface mt-1">{members.length}</span>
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
                <span className="font-label-sm text-xs text-on-surface-variant">{t("members.stat_active_tags")}</span>
                <span className="font-headline-lg text-2xl font-bold text-on-surface mt-1">
                  {uniqueTags.length || 1} Tags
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
                <span className="font-label-sm text-xs text-on-surface-variant">{t("members.stat_active_members", "Thành viên hoạt động")}</span>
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
                <span className="font-label-sm text-xs text-on-surface-variant">{t("members.stat_account_status", "Trạng thái tài khoản")}</span>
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
                <div className="flex items-center gap-2 w-full sm:w-auto flex-1">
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
                    <span className="text-on-surface-variant font-medium">{t("members.filter_by_tag")}</span>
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
                      <th className="py-2.5 px-4 text-right font-semibold">{t("members.col_actions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container-high/50 text-on-surface">
                    {filteredMembers.map((m) => {
                      const initials = m.name
                        .split(" ")
                        .slice(-2)
                        .map((w) => w[0]?.toUpperCase())
                        .join("");

                      return (
                        <tr key={m.id} className="hover:bg-surface-container-low/50 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-primary-fixed text-on-primary-fixed font-bold flex items-center justify-center text-xs shrink-0 shadow-xs">
                                {initials || "MB"}
                              </div>
                              <div className="flex flex-col min-w-0">
                                <span className="font-semibold text-on-surface truncate">{m.name}</span>
                                <span className="text-[11px] text-on-surface-variant font-code-sm truncate">{m.email}</span>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <span className="font-medium text-on-surface">{m.role}</span>
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex flex-wrap gap-1">
                              {m.tags && m.tags.length > 0 ? (
                                m.tags.map((tItem, tIdx) => (
                                  <span
                                    key={tIdx}
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${getTagColorClass(tItem)}`}
                                  >
                                    {tItem}
                                  </span>
                                ))
                              ) : (
                                <span className="text-on-surface-variant text-[11px]">{t("members.no_tags", "Không có tag")}</span>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-on-surface-variant">{m.department}</td>

                          <td className="py-3 px-3 font-code-sm text-[11px] text-on-surface-variant">
                            {m.last_active_at ? new Date(m.last_active_at).toLocaleDateString() : t("members.status_active", "Đang hoạt động")}
                          </td>

                          <td className="py-3 px-4 text-right">
                            <Can
                              I={["member:update_role", "member:remove"]}
                              match="any"
                              fallback={<span className="text-on-surface-variant/40 text-[11px]">-</span>}
                            >
                              <div className="inline-flex items-center gap-1">
                                <Can I="member:update_role">
                                  <button
                                    onClick={() => handleOpenEdit(m)}
                                    disabled={m.role === "Owner" && !isOwner}
                                    className="p-1.5 rounded hover:bg-surface-container-high text-primary disabled:opacity-30 disabled:cursor-not-allowed"
                                    title={t("members.action_edit")}
                                  >
                                    <span className="material-symbols-outlined text-[18px]">edit</span>
                                  </button>
                                </Can>
                                {m.role !== "Owner" && (
                                  <Can I="member:remove">
                                    <button
                                      onClick={() => handleRevokeMember(m.id, m.name)}
                                      className="p-1.5 rounded hover:bg-surface-container-high text-error"
                                      title={t("members.action_revoke")}
                                    >
                                      <span className="material-symbols-outlined text-[18px]">person_remove</span>
                                    </button>
                                  </Can>
                                )}
                              </div>
                            </Can>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Member Cards (< md:) */}
              <div className="md:hidden divide-y divide-surface-container-high/60">
                {filteredMembers.length === 0 ? (
                  <div className="p-4 text-center text-xs text-on-surface-variant">
                    {t("members.no_members_found") || "Không tìm thấy thành viên phù hợp"}
                  </div>
                ) : (
                  filteredMembers.map((m) => {
                    const initials = m.name
                      .split(" ")
                      .slice(-2)
                      .map((w) => w[0]?.toUpperCase())
                      .join("");

                    return (
                      <div key={m.id} className="p-3.5 space-y-2.5 hover:bg-surface-container-low/40 transition-colors">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-primary-fixed text-on-primary-fixed font-bold flex items-center justify-center text-xs shrink-0 shadow-xs">
                              {initials || "MB"}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-xs text-on-surface truncate">{m.name}</div>
                              <div className="text-[11px] text-on-surface-variant font-code-sm truncate">{m.email}</div>
                            </div>
                          </div>
                          <Can I="member:update_role">
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => handleOpenEdit(m)}
                                disabled={m.role === "Owner" && !isOwner}
                                className="p-1.5 rounded-lg hover:bg-surface-container-high text-primary shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
                                title={t("members.action_edit")}
                              >
                                <span className="material-symbols-outlined text-[18px]">edit</span>
                              </button>
                              {m.role !== "Owner" && (
                                <Can I="member:remove">
                                  <button
                                    onClick={() => handleRevokeMember(m.id, m.name)}
                                    className="p-1.5 rounded-lg hover:bg-surface-container-high text-error shrink-0"
                                    title={t("members.action_revoke")}
                                  >
                                    <span className="material-symbols-outlined text-[18px]">person_remove</span>
                                  </button>
                                </Can>
                              )}
                            </div>
                          </Can>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[11px] bg-surface-container-low/60 p-2 rounded-lg">
                          <div>
                            <span className="text-on-surface-variant block text-[10px] uppercase font-semibold">{t("members.col_project_role")}</span>
                            <span className="font-medium text-on-surface">{m.role}</span>
                          </div>
                          <div>
                            <span className="text-on-surface-variant block text-[10px] uppercase font-semibold">{t("members.col_department")}</span>
                            <span className="text-on-surface truncate block">{m.department || "Chưa phân ban"}</span>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <span className="text-on-surface-variant text-[10px] uppercase font-semibold block">{t("members.col_granted_tags")}</span>
                          <div className="flex flex-wrap gap-1">
                            {m.tags && m.tags.length > 0 ? (
                              m.tags.map((tItem, tIdx) => (
                                <span
                                  key={tIdx}
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${getTagColorClass(tItem)}`}
                                >
                                  {tItem}
                                </span>
                              ))
                            ) : (
                              <span className="text-on-surface-variant text-[11px]">{t("members.no_tags", "Không có tag")}</span>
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
            <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md">
              {uniqueTags.map((tag, idx) => {
                const count = members.filter((m) => m.tags?.includes(tag)).length;
                return (
                  <div key={idx} className="p-space-md rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className={`px-2.5 py-0.5 rounded-full font-semibold text-xs ${getTagColorClass(tag)}`}>
                        {tag}
                      </span>
                      <span className="font-code-sm text-[11px] text-primary">{t("members.valid_tag_badge", "Thẻ quyền hợp lệ")}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                      <span className="material-symbols-outlined text-[15px] text-primary">verified_user</span>
                      <span>{t("members.content_access_right", "Quyền truy xuất nội dung")}</span>
                    </div>
                    <div className="pt-2 border-t border-surface-container-high text-[11px] text-on-surface font-medium flex justify-between">
                      <span>{t("members.tag_members_count", { count })}</span>
                      <span className="text-primary hover:underline cursor-pointer">{t("members.edit")}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Tab 3: Audit Logs */}
          {activeTab === "logs" && (
            <div className="p-space-md rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-surface-container-high">
                <h3 className="font-headline-sm text-sm font-bold text-on-surface flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-primary text-[18px]">verified</span>
                  {t("members.logs_heading")}
                </h3>
                <span className="font-code-sm text-[11px] text-on-surface-variant">{t("members.logs_auto_tracked")}</span>
              </div>
              <div className="space-y-2 text-xs">
                {members.slice(0, 5).map((m, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg bg-surface-container-low flex items-center justify-between font-code-sm">
                    <div className="flex items-center gap-2">
                      <span className="text-primary font-semibold">{t("members.log_pass")}</span>
                      <span className="text-on-surface">{m.name}</span>
                      <span className="text-on-surface-variant">
                        {t("members.log_queried_via_tag")} [{m.tags?.[0] || "Public"}]
                      </span>
                    </div>
                    <span className="text-on-surface-variant text-[11px]">Audit Verified</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add Member Modal */}
      {isAddMemberModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-xl border border-outline-variant/30 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container-high pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[18px]">person_add</span>
                </div>
                <h3 className="font-headline-sm text-sm font-bold text-on-surface">{t("members.modal_add_title")}</h3>
              </div>
              <button
                onClick={() => setIsAddMemberModalOpen(false)}
                className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleAddMemberSubmit} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_fullname")}</label>
                <input
                  required
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder={t("members.modal_fullname_placeholder")}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_email")}</label>
                <input
                  required
                  type="email"
                  value={newMemberEmail}
                  onChange={(e) => setNewMemberEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_role")}</label>
                <input
                  value={newMemberRole}
                  onChange={(e) => setNewMemberRole(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_grant_tags")}</label>
                <div className="flex flex-wrap gap-2 pt-1">
                  {["Public-General", "CS-Frontline", "Billing-Tier2", "Tech-Support", "Confidential-Legal"].map((tItem) => {
                    const selected = selectedTagsForNewMember.includes(tItem);
                    return (
                      <button
                        type="button"
                        key={tItem}
                        onClick={() => {
                          if (selected) {
                            setSelectedTagsForNewMember(selectedTagsForNewMember.filter((x) => x !== tItem));
                          } else {
                            setSelectedTagsForNewMember([...selectedTagsForNewMember, tItem]);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-all ${
                          selected
                            ? "bg-primary text-on-primary shadow-xs"
                            : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"
                        }`}
                      >
                        {selected && "✓ "}
                        {tItem}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-surface-container-high">
                <button
                  type="button"
                  onClick={() => setIsAddMemberModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high"
                >
                  {t("members.modal_btn_cancel")}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary-container"
                >
                  {t("members.modal_btn_add")}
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
                <h3 className="font-headline-sm text-sm font-bold text-on-surface">{t("members.modal_edit_title")}</h3>
              </div>
              <button
                onClick={() => setEditingMember(null)}
                className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleEditMemberSubmit} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_fullname")}</label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder={t("members.modal_fullname_placeholder")}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_email")}</label>
                <input
                  required
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="name@tgl-sol.com"
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_department")}</label>
                <input
                  value={editDept}
                  onChange={(e) => setEditDept(e.target.value)}
                  placeholder="Cloud Solutions Department"
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_role")}</label>
                <input
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  placeholder="Developer, Project Lead..."
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_grant_tags")}</label>
                <div className="flex flex-wrap gap-2 pt-1">
                  {["Public-General", "CS-Frontline", "Billing-Tier2", "Tech-Support", "Confidential-Legal"].map((tItem) => {
                    const selected = editTags.includes(tItem);
                    return (
                      <button
                        type="button"
                        key={tItem}
                        onClick={() => {
                          if (selected) {
                            setEditTags(editTags.filter((x) => x !== tItem));
                          } else {
                            setEditTags([...editTags, tItem]);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-all ${
                          selected
                            ? "bg-primary text-on-primary shadow-xs"
                            : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"
                        }`}
                      >
                        {selected && "✓ "}
                        {tItem}
                      </button>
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
                <h3 className="font-headline-sm text-sm font-bold text-on-surface">{t("members.modal_create_tag_title")}</h3>
              </div>
              <button
                onClick={() => setIsCreateTagModalOpen(false)}
                className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_tag_id")}</label>
                <input
                  placeholder={t("members.modal_tag_id_placeholder")}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">{t("members.modal_tag_desc")}</label>
                <textarea
                  placeholder={t("members.modal_tag_desc_placeholder")}
                  rows={2}
                  className="w-full px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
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
                  type="button"
                  onClick={() => {
                    message.success(t("members.tag_created_success"));
                    setIsCreateTagModalOpen(false);
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary-container"
                >
                  {t("members.modal_btn_create_tag")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
