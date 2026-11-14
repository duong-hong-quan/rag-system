"use client";

import { useState, useEffect, useCallback, useMemo, Fragment } from "react";
import { Modal, message, Tooltip } from "antd";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";
import { Breadcrumb } from "@/modules/shared/components/Breadcrumb";
import { PageAccessGuard } from "@/modules/shared/components/PageAccessGuard";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { setSystemConfig } from "@/modules/shared/store/uiSlice";
import {
  listAdminUsers,
  approveUser,
  rejectUser,
  updateUserStatus,
  updateUserRole,
  listAuditLogs,
  getSystemSettings,
  updateSystemSettings,
  getSecurityMatrix,
  updateSecurityMatrix,
} from "@/modules/auth/api/authApi";
import type {
  AdminUser,
  AuditLog,
  SecurityAction,
  SecurityMatrixResponse,
  SystemSettings,
} from "@/modules/auth/types";

function AdminPageContent() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const currentUser = useAppSelector((state) => state.auth.user);
  const currentLocale = i18n.language === "vi" ? "vi-VN" : "en-US";

  const [activeTab, setActiveTab] = useState<"users" | "matrix" | "audit" | "settings">("users");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [counts, setCounts] = useState({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");

  // Dynamic system settings state
  const [settingsForm, setSettingsForm] = useState<SystemSettings>({
    app_title: "TGL Solutions RAG Pro",
    app_subtitle: "RAG Studio Enterprise",
    logo_url: "/logo.svg",
    logo_icon_url: "/logo-icon.svg",
    allowed_domains: ["tgl-sol.com", "tgl-sol.net"],
    support_email: "superadmin@tgl-sol.com",
  });
  const [newDomainInput, setNewDomainInput] = useState("");
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Dynamic security matrix state
  const [securityMatrixData, setSecurityMatrixData] = useState<SecurityMatrixResponse | null>(null);
  const [editedMatrix, setEditedMatrix] = useState<Record<string, string[]>>({});
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [savingMatrix, setSavingMatrix] = useState(false);
  const [matrixFilter, setMatrixFilter] = useState("");
  const [matrixScope, setMatrixScope] = useState<"all" | "project" | "system">("all");

  // Edit / Approve modal state
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [modalRole, setModalRole] = useState("Viewer");
  const [modalDept, setModalDept] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  // Close custom modal on Escape key
  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen]);

  // Load users from API
  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listAdminUsers({
        status: statusFilter,
        role: roleFilter,
        search: searchQuery,
      });
      setUsers(res.users || []);
      if (res.counts) setCounts(res.counts);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      console.error("Failed to load admin users:", err);
      message.error(
        errorMsg || t("admin.error_load_users", "Không thể tải danh sách người dùng")
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, roleFilter, searchQuery, t]);

  // Load audit logs
  const loadAuditLogs = useCallback(async () => {
    try {
      const res = await listAuditLogs({ limit: 50 });
      setAuditLogs(res.logs || []);
    } catch (err) {
      console.warn("Failed to load audit logs:", err);
    }
  }, []);

  // Load system settings
  const loadSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const data = await getSystemSettings();
      setSettingsForm(data);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      console.warn("Failed to load settings:", err);
      message.error(errorMsg || t("admin.save_settings_error", "Không thể tải cấu hình hệ thống"));
    } finally {
      setLoadingSettings(false);
    }
  }, [t]);

  // Save system settings
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsForm.app_title.trim()) {
      message.warning(t("admin.validation_title_required", "Tên hệ thống không được để trống"));
      return;
    }
    if (settingsForm.allowed_domains.length === 0) {
      message.warning(
        t("admin.validation_domains_required", "Vui lòng nhập ít nhất 1 domain được phép")
      );
      return;
    }
    setSavingSettings(true);
    try {
      const updated = await updateSystemSettings({
        app_title: settingsForm.app_title.trim(),
        app_subtitle: settingsForm.app_subtitle.trim(),
        logo_url: settingsForm.logo_url.trim(),
        logo_icon_url: settingsForm.logo_icon_url.trim(),
        allowed_domains: settingsForm.allowed_domains,
        support_email: settingsForm.support_email.trim(),
      });
      setSettingsForm(updated);
      dispatch(setSystemConfig(updated));
      message.success(
        t("admin.save_settings_success", "Cập nhật cấu hình hệ thống thành công")
      );
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(
        errorMsg || t("admin.save_settings_error", "Không thể lưu cấu hình hệ thống")
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddDomain = () => {
    const d = newDomainInput.trim().toLowerCase().replace(/^@/, "");
    if (!d) return;
    if (settingsForm.allowed_domains.includes(d)) {
      message.info(t("admin.domain_already_exists", "Tên miền này đã tồn tại trong danh sách"));
      return;
    }
    setSettingsForm((prev) => ({
      ...prev,
      allowed_domains: [...prev.allowed_domains, d],
    }));
    setNewDomainInput("");
  };

  const handleRemoveDomain = (domToRemove: string) => {
    if (settingsForm.allowed_domains.length <= 1) {
      message.warning(
        t("admin.must_keep_one_domain", "Hệ thống yêu cầu duy trì ít nhất một tên miền")
      );
      return;
    }
    setSettingsForm((prev) => ({
      ...prev,
      allowed_domains: prev.allowed_domains.filter((d) => d !== domToRemove),
    }));
  };

  // Load dynamic security matrix
  const loadMatrix = useCallback(async () => {
    setLoadingMatrix(true);
    try {
      const res = await getSecurityMatrix();
      setSecurityMatrixData(res);
      setEditedMatrix(res.matrix || {});
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      console.error("Failed to load security matrix:", err);
      message.error(
        errorMsg || t("admin.matrix_save_error", "Không thể tải ma trận phân quyền")
      );
    } finally {
      setLoadingMatrix(false);
    }
  }, [t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers();
      if (activeTab === "audit") {
        loadAuditLogs();
      }
      if (activeTab === "settings") {
        loadSettings();
      }
      if (activeTab === "matrix") {
        loadMatrix();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [loadUsers, loadAuditLogs, loadSettings, loadMatrix, activeTab]);

  const handleTogglePermission = (roleCode: string, actionCode: string) => {
    if (roleCode === "super_admin") return;
    setEditedMatrix((prev) => {
      const currentList = prev[roleCode] || [];
      const has = currentList.includes(actionCode);
      const updated = has
        ? currentList.filter((a) => a !== actionCode)
        : [...currentList, actionCode];
      return { ...prev, [roleCode]: updated };
    });
  };

  const hasMatrixChanges = useMemo(() => {
    if (!securityMatrixData) return false;
    return JSON.stringify(editedMatrix) !== JSON.stringify(securityMatrixData.matrix);
  }, [editedMatrix, securityMatrixData]);

  const groupedActions = useMemo(() => {
    const actions = securityMatrixData?.actions || [];
    const query = matrixFilter.trim().toLowerCase();
    const grouped: Record<string, SecurityAction[]> = {};

    for (const act of actions) {
      if (query) {
        const matchName = act.name.toLowerCase().includes(query);
        const matchCode = act.code.toLowerCase().includes(query);
        const matchDesc = act.description?.toLowerCase().includes(query);
        if (!matchName && !matchCode && !matchDesc) continue;
      }
      if (!grouped[act.category]) {
        grouped[act.category] = [];
      }
      grouped[act.category]?.push(act);
    }
    return grouped;
  }, [securityMatrixData?.actions, matrixFilter]);

  const handleSaveMatrix = async () => {
    setSavingMatrix(true);
    try {
      const res = await updateSecurityMatrix(editedMatrix);
      setSecurityMatrixData(res);
      setEditedMatrix(res.matrix || {});
      message.success(t("admin.matrix_saved_success", "Đã lưu ma trận phân quyền thành công"));
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(
        errorMsg || t("admin.matrix_save_error", "Không thể lưu ma trận phân quyền")
      );
    } finally {
      setSavingMatrix(false);
    }
  };

  const handleResetMatrix = () => {
    if (securityMatrixData) {
      setEditedMatrix(securityMatrixData.matrix || {});
    }
  };

  // Quick 1-click Approve
  const handleQuickApprove = async (user: AdminUser) => {
    try {
      await approveUser(user.id, { system_role: "Viewer" });
      message.success(
        t("admin.approve_success", "Đã phê duyệt tài khoản thành công với vai trò Viewer")
      );
      loadUsers();
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(errorMsg || t("admin.approve_error", "Phê duyệt thất bại"));
    }
  };

  // Reject User
  const handleReject = (user: AdminUser) => {
    Modal.confirm({
      title: t("admin.confirm_reject_title", "Từ chối yêu cầu truy cập"),
      content: t("admin.confirm_reject_desc", { name: user.name, email: user.email }),
      okText: t("admin.btn_reject", "Từ chối"),
      okType: "danger",
      cancelText: t("common.cancel", "Hủy"),
      onOk: async () => {
        try {
          await rejectUser(user.id);
          message.success(t("admin.reject_success", "Đã từ chối tài khoản thành công"));
          loadUsers();
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : "";
          message.error(errorMsg || t("common.error_occurred", "Có lỗi xảy ra"));
        }
      },
    });
  };

  // Suspend / Reactivate User
  const handleToggleStatus = async (user: AdminUser) => {
    const newStatus = user.approval_status === "approved" ? "suspended" : "approved";
    const confirmTitle =
      newStatus === "suspended"
        ? t("admin.confirm_suspend_title", "Khóa tài khoản người dùng")
        : t("admin.confirm_activate_title", "Mở khóa tài khoản");

    Modal.confirm({
      title: confirmTitle,
      content: t("admin.confirm_status_desc", { name: user.name, status: newStatus }),
      okText: t("common.confirm", "Xác nhận"),
      okType: newStatus === "suspended" ? "danger" : "primary",
      cancelText: t("common.cancel", "Hủy"),
      onOk: async () => {
        try {
          await updateUserStatus(user.id, newStatus);
          message.success(t("admin.update_status_success", "Đã cập nhật trạng thái người dùng"));
          loadUsers();
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : "";
          message.error(errorMsg || t("common.error_occurred", "Có lỗi xảy ra"));
        }
      },
    });
  };

  // Open Edit / Custom Approve Modal
  const handleOpenEdit = (user: AdminUser) => {
    setSelectedUser(user);
    setModalRole(user.system_role || "Viewer");
    setModalDept(user.department || "TGL Solutions");
    setIsModalOpen(true);
  };

  // Save Modal Form
  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setIsProcessing(true);

    try {
      if (
        selectedUser.approval_status === "pending" ||
        selectedUser.approval_status === "rejected"
      ) {
        await approveUser(selectedUser.id, {
          system_role: modalRole,
          department: modalDept.trim(),
        });
        message.success(t("admin.approve_success", "Đã phê duyệt tài khoản thành công"));
      } else {
        await updateUserRole(selectedUser.id, modalRole);
        message.success(t("admin.role_update_success", "Đã cập nhật vai trò người dùng"));
      }
      setIsModalOpen(false);
      loadUsers();
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(errorMsg || t("common.error_occurred", "Có lỗi xảy ra"));
    } finally {
      setIsProcessing(false);
    }
  };

  const getRoleBadgeClass = (role: string) => {
    if (role === "Super Admin") {
      return "bg-secondary-container/45 text-on-secondary-container border border-secondary/25";
    }
    if (role === "Admin") {
      return "bg-primary-fixed text-on-primary-fixed border border-primary/20";
    }
    if (role === "Member") {
      return "bg-tertiary-fixed/60 text-on-tertiary-fixed border border-tertiary/20";
    }
    return "bg-surface-container-high text-on-surface-variant border border-outline-variant/30";
  };

  const renderStatusBadge = (status: AdminUser["approval_status"]) => {
    if (status === "pending") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-tertiary-fixed/60 text-on-tertiary-fixed border border-tertiary/25 whitespace-nowrap">
          <span className="material-symbols-outlined text-[12px]">hourglass_top</span>
          <span>{t("admin.status_pending", "Chờ phê duyệt")}</span>
        </span>
      );
    }
    if (status === "suspended") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-error-container text-on-error-container border border-error/25 whitespace-nowrap">
          <span className="material-symbols-outlined text-[12px]">block</span>
          <span>{t("admin.status_suspended", "Đã khóa")}</span>
        </span>
      );
    }
    if (status === "rejected") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-error-container text-on-error-container border border-error/25 whitespace-nowrap">
          <span className="material-symbols-outlined text-[12px]">cancel</span>
          <span>{t("admin.status_rejected", "Đã từ chối")}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-secondary-container/35 text-secondary border border-secondary/25 whitespace-nowrap">
        <span className="material-symbols-outlined text-[12px]">check_circle</span>
        <span>{t("admin.status_approved", "Đang hoạt động")}</span>
      </span>
    );
  };

  return (
    <>
      <div className="w-full p-3 sm:p-4 lg:p-6">
        <div className="flex flex-col w-full gap-space-md">
          {/* Header Card */}
          <div className="flex flex-col gap-space-sm bg-surface-container-lowest p-3.5 sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30">
            <Breadcrumb
              items={[
                { label: t("common.home", "Trang chủ"), href: "/", icon: "home" },
                { label: t("admin.nav_title", "Quản trị hệ thống") },
              ]}
            />

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md mt-1">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-headline-lg text-lg sm:text-2xl text-on-surface font-bold tracking-tight">
                    {t("admin.title", "Quản trị Hệ thống & Phân quyền RBAC")}
                  </h1>
                  <span className="px-2.5 py-0.5 rounded-lg bg-primary-fixed text-on-primary-fixed font-code-sm text-xs font-semibold uppercase tracking-wide whitespace-nowrap">
                    {t("admin.console_badge", "Super Admin Console")}
                  </span>
                </div>
                <p className="font-body-md text-xs sm:text-sm text-on-surface-variant mt-1 leading-relaxed">
                  {t(
                    "admin.subtitle",
                    "Kiểm duyệt tài khoản người dùng Google Workspace, phân định vai trò truy cập và giám sát an ninh dữ liệu toàn hệ thống."
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (activeTab === "users") loadUsers();
                    else if (activeTab === "audit") loadAuditLogs();
                    else if (activeTab === "matrix") loadMatrix();
                    else loadSettings();
                  }}
                  className="h-9 px-3.5 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface font-label-md text-xs font-medium transition-colors flex items-center gap-1.5 shadow-xs border border-outline-variant/30 whitespace-nowrap"
                  title={t("common.refresh", "Làm mới")}
                >
                  <span className="material-symbols-outlined text-[16px] text-primary">sync</span>
                  <span>{t("common.refresh", "Làm mới")}</span>
                </button>
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center gap-4 sm:gap-6 border-b border-surface-container-high/60 mt-3 overflow-x-auto no-scrollbar">
              <button
                type="button"
                data-testid="admin-tab-users"
                onClick={() => setActiveTab("users")}
                className={`flex items-center gap-1.5 pb-2.5 px-1 font-label-md text-xs sm:text-sm font-semibold relative transition-all whitespace-nowrap ${
                  activeTab === "users"
                    ? "text-primary after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">group</span>
                <span>{t("admin.tab_users", "Người dùng & Phê duyệt")}</span>
                {counts.pending > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-tertiary text-on-tertiary ml-0.5">
                    {counts.pending}
                  </span>
                )}
              </button>

              <button
                type="button"
                data-testid="admin-tab-matrix"
                onClick={() => setActiveTab("matrix")}
                className={`flex items-center gap-1.5 pb-2.5 px-1 font-label-md text-xs sm:text-sm font-semibold relative transition-all whitespace-nowrap ${
                  activeTab === "matrix"
                    ? "text-primary after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">security</span>
                <span>{t("admin.tab_matrix", "Ma trận Phân quyền RBAC")}</span>
              </button>

              <button
                type="button"
                data-testid="admin-tab-audit"
                onClick={() => setActiveTab("audit")}
                className={`flex items-center gap-1.5 pb-2.5 px-1 font-label-md text-xs sm:text-sm font-semibold relative transition-all whitespace-nowrap ${
                  activeTab === "audit"
                    ? "text-primary after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">history</span>
                <span>{t("admin.tab_audit", "Nhật ký Kiểm toán (Audit Logs)")}</span>
              </button>

              <button
                type="button"
                data-testid="admin-tab-settings"
                onClick={() => setActiveTab("settings")}
                className={`flex items-center gap-1.5 pb-2.5 px-1 font-label-md text-xs sm:text-sm font-semibold relative transition-all whitespace-nowrap ${
                  activeTab === "settings"
                    ? "text-primary after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">tune</span>
                <span>{t("admin.tab_settings", "Cấu hình Hệ thống")}</span>
              </button>
            </div>
          </div>

          {/* KPI Stat Cards — Scoped strictly to Users & Approvals Tab */}
          {activeTab === "users" && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-space-sm sm:gap-space-md">
              <div className="p-3 sm:p-space-md rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs flex items-center justify-between gap-2">
                <div>
                  <span className="font-label-sm text-xs text-on-surface-variant block">
                    {t("admin.stat_total_users", "Tổng tài khoản")}
                  </span>
                  <span className="font-headline-md text-lg sm:text-2xl font-bold text-on-surface mt-0.5 block">
                    {counts.total}
                  </span>
                </div>
                <div className="w-10 h-10 rounded-xl bg-primary-fixed text-on-primary-fixed flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]">group</span>
                </div>
              </div>

              <div className="p-3 sm:p-space-md rounded-xl bg-tertiary-fixed/35 border border-tertiary/30 shadow-xs flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-label-sm text-xs text-on-surface font-semibold block">
                      {t("admin.stat_pending_approval", "Chờ duyệt")}
                    </span>
                    {counts.pending > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-tertiary text-on-tertiary uppercase">
                        {t("admin.badge_action_needed", "Cần duyệt")}
                      </span>
                    )}
                  </div>
                  <span className="font-headline-md text-lg sm:text-2xl font-bold text-tertiary mt-0.5 block">
                    {counts.pending}
                  </span>
                </div>
                <div className="w-10 h-10 rounded-xl bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]">hourglass_top</span>
                </div>
              </div>

              <div className="p-3 sm:p-space-md rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs flex items-center justify-between gap-2">
                <div>
                  <span className="font-label-sm text-xs text-on-surface-variant block">
                    {t("admin.stat_active_users", "Đang hoạt động")}
                  </span>
                  <span className="font-headline-md text-lg sm:text-2xl font-bold text-secondary mt-0.5 block">
                    {counts.approved}
                  </span>
                </div>
                <div className="w-10 h-10 rounded-xl bg-secondary-container/35 text-secondary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]">verified_user</span>
                </div>
              </div>

              <div className="p-3 sm:p-space-md rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs flex items-center justify-between gap-2">
                <div>
                  <span className="font-label-sm text-xs text-on-surface-variant block">
                    {t("admin.stat_suspended", "Khóa / Từ chối")}
                  </span>
                  <span className="font-headline-md text-lg sm:text-2xl font-bold text-error mt-0.5 block">
                    {counts.suspended + counts.rejected}
                  </span>
                </div>
                <div className="w-10 h-10 rounded-xl bg-error-container/60 text-error flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]">block</span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: USERS & APPROVALS */}
          {activeTab === "users" && (
            <div className="rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs overflow-hidden">
              {/* Filter Toolbar */}
              <div className="p-3 sm:p-4 border-b border-surface-container-high/60 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1 max-w-md">
                  <div className="relative w-full">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">
                      search
                    </span>
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t(
                        "admin.search_placeholder",
                        "Tìm theo tên, email, phòng ban..."
                      )}
                      className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {/* Status filter */}
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:outline-none cursor-pointer"
                  >
                    <option value="all">
                      {t("admin.filter_all_status", "Tất cả trạng thái")}
                    </option>
                    <option value="pending">{t("admin.status_pending", "Chờ phê duyệt")}</option>
                    <option value="approved">
                      {t("admin.status_approved", "Đang hoạt động")}
                    </option>
                    <option value="suspended">{t("admin.status_suspended", "Đã khóa")}</option>
                    <option value="rejected">{t("admin.status_rejected", "Đã từ chối")}</option>
                  </select>

                  {/* Role filter */}
                  <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:outline-none cursor-pointer"
                  >
                    <option value="all">{t("admin.filter_all_roles", "Tất cả vai trò")}</option>
                    <option value="Super Admin">Super Admin</option>
                    <option value="Admin">Admin</option>
                    <option value="Member">Member</option>
                    <option value="Viewer">Viewer</option>
                  </select>
                </div>
              </div>

              {/* Desktop / Tablet Users Table (>= md:) */}
              <div className="overflow-x-auto hidden md:block">
                <table className="w-full text-left border-collapse font-body-sm text-xs">
                  <thead>
                    <tr className="bg-surface-container-low/70 text-on-surface-variant font-label-sm text-[12px] border-b border-surface-container-high">
                      <th className="py-2.5 px-4 font-semibold">
                        {t("admin.col_user", "Người dùng")}
                      </th>
                      <th className="py-2.5 px-3 font-semibold">
                        {t("admin.col_auth", "Xác thực")}
                      </th>
                      <th className="py-2.5 px-3 font-semibold">
                        {t("admin.col_role", "Vai trò hệ thống")}
                      </th>
                      <th className="py-2.5 px-3 font-semibold">
                        {t("admin.col_status", "Trạng thái")}
                      </th>
                      <th className="py-2.5 px-3 font-semibold">
                        {t("admin.col_created", "Thời điểm đăng ký")}
                      </th>
                      <th className="py-2.5 px-4 text-right font-semibold">
                        {t("admin.col_actions", "Thao tác")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container-high/50 text-on-surface">
                    {loading ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-xs text-on-surface-variant">
                          <span className="material-symbols-outlined animate-spin text-primary text-[24px]">
                            progress_activity
                          </span>
                          <span className="block mt-1">
                            {t("common.loading", "Đang tải dữ liệu...")}
                          </span>
                        </td>
                      </tr>
                    ) : users.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-xs text-on-surface-variant">
                          {t("admin.no_users_found", "Không tìm thấy người dùng phù hợp")}
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => {
                        const isPending = u.approval_status === "pending";
                        const isSuspended = u.approval_status === "suspended";
                        const isRejected = u.approval_status === "rejected";
                        const isSelf =
                          u.email.toLowerCase() === currentUser?.email?.toLowerCase();

                        return (
                          <tr
                            key={u.id}
                            className="hover:bg-surface-container-low/50 transition-colors"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-full bg-primary-fixed text-on-primary-fixed font-bold flex items-center justify-center text-xs shrink-0 shadow-xs">
                                  {u.name ? u.name[0]?.toUpperCase() : "U"}
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-semibold text-on-surface truncate">
                                      {u.name}
                                    </span>
                                    {isSelf && (
                                      <span className="px-1.5 py-0.2 rounded text-[9px] bg-primary/10 text-primary font-semibold whitespace-nowrap">
                                        {t("admin.badge_you", "Bạn")}
                                      </span>
                                    )}
                                    {u.project_count !== undefined && u.project_count > 0 && (
                                      <Tooltip
                                        title={
                                          u.projects && u.projects.length > 0
                                            ? `${t("admin.projects", "Dự án")}: ${u.projects.join(
                                                ", "
                                              )}`
                                            : `${u.project_count} ${t(
                                                "admin.projects_count",
                                                "dự án"
                                              )}`
                                        }
                                      >
                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] bg-surface-container-high text-on-surface-variant font-medium cursor-help">
                                          <span className="material-symbols-outlined text-[12px] text-primary">
                                            folder
                                          </span>
                                          <span>{u.project_count}</span>
                                        </span>
                                      </Tooltip>
                                    )}
                                  </div>
                                  <span className="text-[11px] text-on-surface-variant font-code-sm truncate">
                                    {u.email}
                                  </span>
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              {u.auth_provider === "google" ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container-low border border-outline-variant/30 text-on-surface whitespace-nowrap">
                                  <span className="material-symbols-outlined text-[13px] text-primary">
                                    account_circle
                                  </span>
                                  <span>{t("admin.auth_google_sso", "Google SSO")}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary-fixed text-on-primary-fixed whitespace-nowrap">
                                  <span className="material-symbols-outlined text-[12px]">key</span>
                                  <span>{t("admin.auth_local_admin", "Local Admin")}</span>
                                </span>
                              )}
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${getRoleBadgeClass(
                                  u.system_role
                                )}`}
                              >
                                {u.system_role}
                              </span>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              {renderStatusBadge(u.approval_status)}
                            </td>

                            <td className="py-3 px-3 font-code-sm text-[11px] text-on-surface-variant whitespace-nowrap">
                              {u.created_at
                                ? new Date(u.created_at).toLocaleString(currentLocale)
                                : "-"}
                            </td>

                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1 justify-end">
                                {isPending ? (
                                  <>
                                    <Tooltip
                                      title={t("admin.btn_quick_approve", "Duyệt nhanh (Viewer)")}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleQuickApprove(u)}
                                        className="p-1.5 rounded-lg bg-secondary-container/40 hover:bg-secondary-container text-secondary transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[18px]">
                                          check
                                        </span>
                                      </button>
                                    </Tooltip>
                                    <Tooltip
                                      title={t(
                                        "admin.btn_custom_approve",
                                        "Duyệt và phân vai trò cụ thể"
                                      )}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleOpenEdit(u)}
                                        className="p-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[18px]">
                                          tune
                                        </span>
                                      </button>
                                    </Tooltip>
                                    <Tooltip title={t("admin.btn_reject", "Từ chối")}>
                                      <button
                                        type="button"
                                        onClick={() => handleReject(u)}
                                        className="p-1.5 rounded-lg bg-error-container/50 hover:bg-error-container text-error transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[18px]">
                                          close
                                        </span>
                                      </button>
                                    </Tooltip>
                                  </>
                                ) : isRejected ? (
                                  <Tooltip title={t("admin.btn_reapprove", "Phê duyệt lại")}>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEdit(u)}
                                      className="p-1.5 rounded-lg bg-secondary-container/40 hover:bg-secondary-container text-secondary transition-colors"
                                    >
                                      <span className="material-symbols-outlined text-[18px]">
                                        how_to_reg
                                      </span>
                                    </button>
                                  </Tooltip>
                                ) : (
                                  <>
                                    <Tooltip title={t("admin.btn_edit_role", "Chỉnh sửa vai trò")}>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenEdit(u)}
                                        className="p-1.5 rounded-lg hover:bg-surface-container-high text-primary transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[18px]">
                                          edit
                                        </span>
                                      </button>
                                    </Tooltip>
                                    {!isSelf && (
                                      <Tooltip
                                        title={
                                          isSuspended
                                            ? t("admin.btn_activate", "Mở khóa")
                                            : t("admin.btn_suspend", "Khóa tài khoản")
                                        }
                                      >
                                        <button
                                          type="button"
                                          onClick={() => handleToggleStatus(u)}
                                          className={`p-1.5 rounded-lg hover:bg-surface-container-high transition-colors ${
                                            isSuspended ? "text-secondary" : "text-error"
                                          }`}
                                        >
                                          <span className="material-symbols-outlined text-[18px]">
                                            {isSuspended ? "lock_open" : "lock"}
                                          </span>
                                        </button>
                                      </Tooltip>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile User Cards (< md:) */}
              <div className="md:hidden divide-y divide-surface-container-high/60">
                {loading ? (
                  <div className="p-6 text-center text-xs text-on-surface-variant">
                    {t("common.loading", "Đang tải dữ liệu...")}
                  </div>
                ) : users.length === 0 ? (
                  <div className="p-6 text-center text-xs text-on-surface-variant">
                    {t("admin.no_users_found", "Không tìm thấy người dùng phù hợp")}
                  </div>
                ) : (
                  users.map((u) => {
                    const isPending = u.approval_status === "pending";
                    const isSuspended = u.approval_status === "suspended";
                    const isRejected = u.approval_status === "rejected";
                    const isSelf =
                      u.email.toLowerCase() === currentUser?.email?.toLowerCase();

                    return (
                      <div
                        key={u.id}
                        className="p-3.5 space-y-2.5 hover:bg-surface-container-low/40 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-primary-fixed text-on-primary-fixed font-bold flex items-center justify-center text-xs shrink-0 shadow-xs">
                              {u.name ? u.name[0]?.toUpperCase() : "U"}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-xs text-on-surface truncate">
                                  {u.name}
                                </span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.2 rounded text-[9px] bg-primary/10 text-primary font-semibold">
                                    {t("admin.badge_you", "Bạn")}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-on-surface-variant font-code-sm truncate">
                                {u.email}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {isPending ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleQuickApprove(u)}
                                  className="p-1.5 rounded-lg bg-secondary-container/40 text-secondary"
                                  title={t("admin.btn_quick_approve", "Duyệt nhanh (Viewer)")}
                                >
                                  <span className="material-symbols-outlined text-[18px]">
                                    check
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(u)}
                                  className="p-1.5 rounded-lg bg-primary/10 text-primary"
                                  title={t(
                                    "admin.btn_custom_approve",
                                    "Duyệt và phân vai trò cụ thể"
                                  )}
                                >
                                  <span className="material-symbols-outlined text-[18px]">
                                    tune
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleReject(u)}
                                  className="p-1.5 rounded-lg bg-error-container/50 text-error"
                                  title={t("admin.btn_reject", "Từ chối")}
                                >
                                  <span className="material-symbols-outlined text-[18px]">
                                    close
                                  </span>
                                </button>
                              </>
                            ) : isRejected ? (
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(u)}
                                className="p-1.5 rounded-lg bg-secondary-container/40 text-secondary"
                                title={t("admin.btn_reapprove", "Phê duyệt lại")}
                              >
                                <span className="material-symbols-outlined text-[18px]">
                                  how_to_reg
                                </span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(u)}
                                  className="p-1.5 rounded-lg hover:bg-surface-container-high text-primary"
                                  title={t("admin.btn_edit_role", "Chỉnh sửa vai trò")}
                                >
                                  <span className="material-symbols-outlined text-[18px]">
                                    edit
                                  </span>
                                </button>
                                {!isSelf && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleStatus(u)}
                                    className={`p-1.5 rounded-lg hover:bg-surface-container-high ${
                                      isSuspended ? "text-secondary" : "text-error"
                                    }`}
                                    title={
                                      isSuspended
                                        ? t("admin.btn_activate", "Mở khóa")
                                        : t("admin.btn_suspend", "Khóa tài khoản")
                                    }
                                  >
                                    <span className="material-symbols-outlined text-[18px]">
                                      {isSuspended ? "lock_open" : "lock"}
                                    </span>
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 flex-wrap bg-surface-container-low/60 p-2 rounded-lg text-[11px]">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${getRoleBadgeClass(
                              u.system_role
                            )}`}
                          >
                            {u.system_role}
                          </span>
                          {renderStatusBadge(u.approval_status)}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 2: DYNAMIC RESOURCE POLICY & RBAC MATRIX */}
          {activeTab === "matrix" && (
            <div className="p-space-md sm:p-space-lg rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs space-y-5 animate-fadeIn">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-surface-container-high/60">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[22px]">
                      security
                    </span>
                    <h3 className="text-sm font-bold text-on-surface">
                      {t(
                        "admin.matrix_heading",
                        "Ma trận Phân quyền & Chính sách Tài nguyên (Resource Policy & RBAC)"
                      )}
                    </h3>
                  </div>
                  <p className="text-xs text-on-surface-variant mt-1 max-w-2xl leading-relaxed">
                    {t(
                      "admin.matrix_desc",
                      "Bảng điều khiển phân quyền tương tác theo Chính sách Tài nguyên (PBAC). Tích chọn quyền hạn cho từng vai trò và lưu thay đổi trực tiếp vào hệ thống."
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2.5 self-end md:self-center shrink-0 flex-wrap">
                  {hasMatrixChanges && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-tertiary-fixed/50 text-on-tertiary-fixed border border-tertiary/30 animate-pulse">
                      <span className="material-symbols-outlined text-[14px]">
                        edit_notifications
                      </span>
                      <span>{t("admin.matrix_has_changes", "Có thay đổi chưa lưu")}</span>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleResetMatrix}
                    disabled={!hasMatrixChanges || savingMatrix || loadingMatrix}
                    className="px-3 py-1.5 rounded-lg border border-outline-variant/30 hover:bg-surface-container-high text-xs font-semibold text-on-surface disabled:opacity-40 transition-colors"
                  >
                    {t("admin.matrix_reset_btn", "Đặt lại")}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveMatrix}
                    disabled={!hasMatrixChanges || savingMatrix || loadingMatrix}
                    className="px-4 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold shadow-xs disabled:opacity-40 transition-colors flex items-center gap-1.5"
                  >
                    {savingMatrix ? (
                      <>
                        <span className="material-symbols-outlined text-[14px] animate-spin">
                          progress_activity
                        </span>
                        <span>{t("admin.matrix_saving", "Đang lưu...")}</span>
                      </>
                    ) : (
                      <>
                        <span className="material-symbols-outlined text-[16px]">save</span>
                        <span>{t("admin.matrix_save_btn", "Lưu thay đổi phân quyền")}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Filters Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">
                    search
                  </span>
                  <input
                    type="text"
                    value={matrixFilter}
                    onChange={(e) => setMatrixFilter(e.target.value)}
                    placeholder={t(
                      "admin.matrix_filter_placeholder",
                      "Tìm kiếm tác vụ, mã tài nguyên..."
                    )}
                    className="w-full pl-9 pr-8 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                  />
                  {matrixFilter && (
                    <button
                      type="button"
                      onClick={() => setMatrixFilter("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface"
                    >
                      <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  )}
                </div>

                <div className="flex p-0.5 bg-surface-container-high rounded-lg text-xs font-medium overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setMatrixScope("all")}
                    className={`px-3 py-1 rounded-md transition-all whitespace-nowrap ${
                      matrixScope === "all"
                        ? "bg-surface-container-lowest text-on-surface font-semibold shadow-2xs"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    {t("admin.matrix_filter_all", "Tất cả vai trò")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMatrixScope("project")}
                    className={`px-3 py-1 rounded-md transition-all whitespace-nowrap ${
                      matrixScope === "project"
                        ? "bg-surface-container-lowest text-on-surface font-semibold shadow-2xs"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    {t("admin.matrix_filter_project", "Vai trò Dự án")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMatrixScope("system")}
                    className={`px-3 py-1 rounded-md transition-all whitespace-nowrap ${
                      matrixScope === "system"
                        ? "bg-surface-container-lowest text-on-surface font-semibold shadow-2xs"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    {t("admin.matrix_filter_system", "Vai trò Hệ thống")}
                  </button>
                </div>
              </div>

              {/* Dynamic Grid Table */}
              {loadingMatrix ? (
                <div className="p-12 text-center text-xs text-on-surface-variant flex flex-col items-center justify-center gap-2">
                  <span className="material-symbols-outlined text-[28px] animate-spin text-primary">
                    progress_activity
                  </span>
                  <span>{t("common.loading", "Đang tải dữ liệu...")}</span>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-outline-variant/30">
                  <table className="w-full text-left border-collapse font-body-sm text-xs">
                    <thead>
                      <tr className="bg-surface-container-low text-on-surface font-semibold border-b border-surface-container-high">
                        <th className="py-3 px-4 min-w-[240px]">
                          {t("admin.capability", "Tác vụ nghiệp vụ")}
                        </th>
                        {(securityMatrixData?.roles || [])
                          .filter((r) => matrixScope === "all" || r.scope === matrixScope)
                          .map((r) => (
                            <th key={r.code} className="py-3 px-3 text-center min-w-[110px]">
                              <div className="flex flex-col items-center">
                                <span className="font-semibold text-on-surface whitespace-nowrap">
                                  {r.name}
                                </span>
                                <span className="text-[10px] text-on-surface-variant font-code-sm whitespace-nowrap">
                                  {r.scope === "system"
                                    ? t("admin.scope_system", "Hệ thống")
                                    : t("admin.scope_project", "Dự án")}
                                </span>
                              </div>
                            </th>
                          ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-container-high/40 text-on-surface">
                      {Object.entries(groupedActions).map(([cat, actions]) => {
                        const catIcons: Record<string, { icon: string; label: string }> = {
                          project: {
                            icon: "folder",
                            label: t("admin.matrix_cat_project", "Dự án (Project Resources)"),
                          },
                          document: {
                            icon: "description",
                            label: t(
                              "admin.matrix_cat_document",
                              "Tài liệu & Ingest (Document Resources)"
                            ),
                          },
                          member: {
                            icon: "group",
                            label: t("admin.matrix_cat_member", "Thành viên (Member Resources)"),
                          },
                          rag: {
                            icon: "forum",
                            label: t(
                              "admin.matrix_cat_rag",
                              "Hỏi đáp RAG (Chat & Query Resources)"
                            ),
                          },
                          openproject: {
                            icon: "sync_alt",
                            label: t(
                              "admin.matrix_cat_openproject",
                              "Tích hợp OpenProject (Integration Resources)"
                            ),
                          },
                          system: {
                            icon: "admin_panel_settings",
                            label: t(
                              "admin.matrix_cat_system",
                              "Quản trị Hệ thống (System Resources)"
                            ),
                          },
                        };
                        const catInfo = catIcons[cat] || { icon: "category", label: cat };
                        const visibleRoles = (securityMatrixData?.roles || []).filter(
                          (r) => matrixScope === "all" || r.scope === matrixScope
                        );

                        return (
                          <Fragment key={cat}>
                            <tr className="bg-surface-container-high/40 border-y border-surface-container-high font-semibold text-on-surface">
                              <td
                                colSpan={visibleRoles.length + 1}
                                className="py-2 px-4 text-primary"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="material-symbols-outlined text-[16px]">
                                    {catInfo.icon}
                                  </span>
                                  <span>{catInfo.label}</span>
                                </div>
                              </td>
                            </tr>

                            {actions.map((act) => (
                              <tr
                                key={act.code}
                                className="hover:bg-surface-container-low/60 transition-colors"
                              >
                                <td className="py-2.5 px-4">
                                  <div className="flex flex-col">
                                    <span className="font-medium text-on-surface">{act.name}</span>
                                    <span className="text-[10px] text-on-surface-variant font-code-sm">
                                      {act.code}
                                    </span>
                                    {act.description && (
                                      <span className="text-[10.5px] text-on-surface-variant/80 mt-0.5 line-clamp-1">
                                        {act.description}
                                      </span>
                                    )}
                                  </div>
                                </td>

                                {visibleRoles.map((role) => {
                                  const isAllowed = (editedMatrix[role.code] || []).includes(
                                    act.code
                                  );
                                  const isSuperAdminRole = role.code === "super_admin";

                                  return (
                                    <td key={role.code} className="py-2.5 px-3 text-center">
                                      {isSuperAdminRole ? (
                                        <Tooltip
                                          title={t(
                                            "admin.matrix_root_access",
                                            "Toàn quyền hệ thống (Root Bypass)"
                                          )}
                                        >
                                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-secondary-container/45 text-on-secondary-container select-none">
                                            <span className="material-symbols-outlined text-[15px]">
                                              verified
                                            </span>
                                          </span>
                                        </Tooltip>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleTogglePermission(role.code, act.code)
                                          }
                                          className={`w-6 h-6 mx-auto rounded-md border flex items-center justify-center transition-all ${
                                            isAllowed
                                              ? "bg-primary border-primary text-on-primary shadow-2xs"
                                              : "bg-surface-container-low border-outline-variant/50 text-transparent hover:border-primary/50"
                                          }`}
                                        >
                                          <span className="material-symbols-outlined text-[16px] leading-none font-bold">
                                            check
                                          </span>
                                        </button>
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: AUDIT LOGS */}
          {activeTab === "audit" && (
            <div className="rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs overflow-hidden">
              <div className="p-3 sm:p-4 border-b border-surface-container-high/60 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-on-surface">
                    {t("admin.audit_title", "Nhật ký Kiểm toán An ninh (Audit Trail)")}
                  </h3>
                  <p className="text-xs text-on-surface-variant mt-0.5">
                    {t(
                      "admin.audit_desc",
                      "Theo dõi thời gian thực các thao tác nhạy cảm trên hệ thống."
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadAuditLogs}
                  className="p-1.5 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface shrink-0"
                  title={t("common.refresh", "Làm mới")}
                >
                  <span className="material-symbols-outlined text-[18px]">sync</span>
                </button>
              </div>

              {/* Desktop Audit Table (>= md:) */}
              <div className="overflow-x-auto hidden md:block">
                <table className="w-full text-left border-collapse font-body-sm text-xs">
                  <thead>
                    <tr className="bg-surface-container-low text-on-surface-variant font-label-sm text-[12px] border-b border-surface-container-high">
                      <th className="py-2.5 px-4 font-semibold">
                        {t("admin.audit_col_time", "Thời gian")}
                      </th>
                      <th className="py-2.5 px-3 font-semibold">
                        {t("admin.audit_col_user", "Người thực hiện")}
                      </th>
                      <th className="py-2.5 px-3 font-semibold">
                        {t("admin.audit_col_action", "Hành động")}
                      </th>
                      <th className="py-2.5 px-3 font-semibold">
                        {t("admin.audit_col_target", "Đối tượng")}
                      </th>
                      <th className="py-2.5 px-4 font-semibold">
                        {t("admin.audit_col_details", "Chi tiết")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container-high/50 text-on-surface">
                    {auditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-xs text-on-surface-variant">
                          {t("admin.no_audit_logs", "Chưa có bản ghi kiểm toán nào")}
                        </td>
                      </tr>
                    ) : (
                      auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-surface-container-low/50 font-code-sm">
                          <td className="py-2.5 px-4 text-on-surface-variant whitespace-nowrap">
                            {new Date(log.created_at).toLocaleString(currentLocale)}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-primary">
                            {log.user_email}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container-high text-on-surface">
                              {log.action}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-on-surface-variant">{log.target_type}</td>
                          <td className="py-2.5 px-4 text-on-surface-variant text-[11px] truncate max-w-xs">
                            {JSON.stringify(log.details)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Audit Cards (< md:) */}
              <div className="md:hidden divide-y divide-surface-container-high/60">
                {auditLogs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-on-surface-variant">
                    {t("admin.no_audit_logs", "Chưa có bản ghi kiểm toán nào")}
                  </div>
                ) : (
                  auditLogs.map((log) => (
                    <div key={log.id} className="p-3.5 space-y-1.5 font-code-sm text-xs">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container-high text-on-surface">
                          {log.action}
                        </span>
                        <span className="text-[11px] text-on-surface-variant">
                          {new Date(log.created_at).toLocaleString(currentLocale)}
                        </span>
                      </div>
                      <div className="font-semibold text-primary truncate">{log.user_email}</div>
                      <div className="text-[11px] text-on-surface-variant break-all">
                        {log.target_type}: {JSON.stringify(log.details)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 4: SYSTEM SETTINGS & BRANDING */}
          {activeTab === "settings" && (
            <div className="bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 p-4 sm:p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-container-high/60">
                <div>
                  <h2 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[22px]">tune</span>
                    <span>
                      {t("admin.settings_title", "Cấu hình Hệ thống & Nhận diện Thương hiệu")}
                    </span>
                  </h2>
                  <p className="font-body-md text-xs sm:text-sm text-on-surface-variant mt-1">
                    {t(
                      "admin.settings_desc",
                      "Tùy biến tên hệ thống, logo, email liên hệ và danh sách tên miền Google Workspace được phép truy cập."
                    )}
                  </p>
                </div>
                {settingsForm.updated_at && (
                  <span className="text-[11px] font-code-sm text-on-surface-variant bg-surface-container-low px-3 py-1 rounded-lg border border-outline-variant/30">
                    {t("admin.last_updated", "Cập nhật lần cuối")}:{" "}
                    {new Date(settingsForm.updated_at).toLocaleString(currentLocale)}
                  </span>
                )}
              </div>

              {loadingSettings ? (
                <div className="py-12 text-center text-xs text-on-surface-variant flex flex-col items-center justify-center gap-2">
                  <span className="material-symbols-outlined animate-spin text-[28px] text-primary">
                    progress_activity
                  </span>
                  <span>{t("common.loading", "Đang tải...")}</span>
                </div>
              ) : (
                <form onSubmit={handleSaveSettings} className="space-y-6">
                  {/* Branding Information Section */}
                  <div className="space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 text-primary">
                      <span className="material-symbols-outlined text-[16px]">palette</span>
                      <span>{t("admin.section_brand", "Nhận diện Thương hiệu")}</span>
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-semibold text-on-surface block mb-1.5">
                          {t("admin.field_app_title", "Tên Ứng dụng / Hệ thống")}{" "}
                          <span className="text-error">*</span>
                        </label>
                        <input
                          type="text"
                          value={settingsForm.app_title}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, app_title: e.target.value })
                          }
                          placeholder={t("app.title", "TGL Solutions RAG Pro")}
                          className="w-full px-3.5 py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs sm:text-sm text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                        />
                        <p className="text-[11px] text-on-surface-variant mt-1">
                          {t(
                            "admin.field_app_title_hint",
                            "Hiển thị trên thanh tiêu đề, đầu trang và thẻ trình duyệt."
                          )}
                        </p>
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-on-surface block mb-1.5">
                          {t("admin.field_app_subtitle", "Mô tả / Khẩu hiệu")}
                        </label>
                        <input
                          type="text"
                          value={settingsForm.app_subtitle}
                          onChange={(e) =>
                            setSettingsForm({ ...settingsForm, app_subtitle: e.target.value })
                          }
                          placeholder={t(
                            "auth.portal_subtitle",
                            "Cổng Xác thực Google Workspace Doanh nghiệp"
                          )}
                          className="w-full px-3.5 py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs sm:text-sm text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                        />
                        <p className="text-[11px] text-on-surface-variant mt-1">
                          {t(
                            "admin.field_app_subtitle_hint",
                            "Phụ đề hiển thị trên cổng đăng nhập doanh nghiệp."
                          )}
                        </p>
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-on-surface block mb-1.5">
                          {t("admin.field_logo_url", "Đường dẫn Logo đầy đủ (Horizontal Logo)")}
                        </label>
                        <div className="flex gap-2 items-center">
                          <input
                            type="text"
                            value={settingsForm.logo_url}
                            onChange={(e) =>
                              setSettingsForm({ ...settingsForm, logo_url: e.target.value })
                            }
                            placeholder="/logo.svg"
                            className="flex-1 px-3.5 py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface font-code-sm focus:ring-1 focus:ring-primary focus:outline-none"
                          />
                          <div className="h-10 w-24 bg-surface-container-low rounded-lg border border-outline-variant/30 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={settingsForm.logo_url || "/logo.svg"}
                              alt={t("admin.logo_preview_alt", "Logo")}
                              className="max-h-full max-w-full object-contain"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = "/logo.svg";
                              }}
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-on-surface-variant mt-1">
                          {t("admin.field_logo_url_hint", "Logo ngang hiển thị trên Sidebar menu.")}
                        </p>
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-on-surface block mb-1.5">
                          {t("admin.field_logo_icon_url", "Đường dẫn Icon Logo (Vuông)")}
                        </label>
                        <div className="flex gap-2 items-center">
                          <input
                            type="text"
                            value={settingsForm.logo_icon_url}
                            onChange={(e) =>
                              setSettingsForm({ ...settingsForm, logo_icon_url: e.target.value })
                            }
                            placeholder="/logo-icon.svg"
                            className="flex-1 px-3.5 py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface font-code-sm focus:ring-1 focus:ring-primary focus:outline-none"
                          />
                          <div className="h-10 w-10 bg-surface-container-low rounded-lg border border-outline-variant/30 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={settingsForm.logo_icon_url || "/logo-icon.svg"}
                              alt={t("admin.icon_preview_alt", "Icon")}
                              className="max-h-full max-w-full object-contain"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = "/logo-icon.svg";
                              }}
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-on-surface-variant mt-1">
                          {t(
                            "admin.field_logo_icon_hint",
                            "Icon logo hình vuông hiển thị tại thẻ đăng nhập và favicon."
                          )}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Security & Access Restriction Section */}
                  <div className="space-y-4 pt-4 border-t border-surface-container-high/60">
                    <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 text-primary">
                      <span className="material-symbols-outlined text-[16px]">
                        domain_verification
                      </span>
                      <span>
                        {t(
                          "admin.section_access_domains",
                          "Phân quyền Tên miền Google Workspace"
                        )}
                      </span>
                    </h3>

                    <div>
                      <label className="text-xs font-semibold text-on-surface block mb-1.5">
                        {t(
                          "admin.field_allowed_domains",
                          "Danh sách Tên miền Google Workspace được cấp phép"
                        )}{" "}
                        <span className="text-error">*</span>
                      </label>
                      <p className="text-[11px] text-on-surface-variant mb-3">
                        {t(
                          "admin.allowed_domains_hint",
                          "Chỉ người dùng sở hữu email thuộc các domain này mới được phép đăng nhập Google."
                        )}
                      </p>

                      <div className="flex flex-wrap gap-2 mb-3">
                        {settingsForm.allowed_domains.map((domain) => (
                          <div
                            key={domain}
                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs font-semibold text-on-surface shadow-2xs"
                          >
                            <span className="material-symbols-outlined text-[15px] text-secondary">
                              verified
                            </span>
                            <span>@{domain}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveDomain(domain)}
                              className="text-on-surface-variant hover:text-error p-0.5 rounded transition-colors ml-1 cursor-pointer"
                              title={t("common.delete", "Xóa")}
                            >
                              <span className="material-symbols-outlined text-[14px]">close</span>
                            </button>
                          </div>
                        ))}
                      </div>

                      <div className="flex gap-2 max-w-md flex-wrap sm:flex-nowrap">
                        <div className="relative flex-1 min-w-[180px]">
                          <span className="absolute left-3 top-2.5 text-on-surface-variant text-xs">
                            @
                          </span>
                          <input
                            type="text"
                            value={newDomainInput}
                            onChange={(e) => setNewDomainInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddDomain();
                              }
                            }}
                            placeholder={t(
                              "admin.add_domain_placeholder",
                              "Nhập domain mới (vd: company.com)"
                            )}
                            className="w-full pl-7 pr-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface font-code-sm focus:ring-1 focus:ring-primary focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleAddDomain}
                          className="px-4 py-2 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface font-label-md text-xs font-semibold transition-colors flex items-center gap-1 shrink-0 border border-outline-variant/30 cursor-pointer whitespace-nowrap"
                        >
                          <span className="material-symbols-outlined text-[16px] text-primary">
                            add
                          </span>
                          <span>{t("admin.btn_add_domain", "Thêm domain")}</span>
                        </button>
                      </div>
                    </div>

                    <div className="max-w-md pt-2">
                      <label className="text-xs font-semibold text-on-surface block mb-1.5">
                        {t("admin.field_support_email", "Email Liên hệ Hỗ trợ")}{" "}
                        <span className="text-error">*</span>
                      </label>
                      <input
                        type="email"
                        value={settingsForm.support_email}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, support_email: e.target.value })
                        }
                        placeholder="superadmin@tgl-sol.com"
                        className="w-full px-3.5 py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs sm:text-sm text-on-surface font-code-sm focus:ring-1 focus:ring-primary focus:outline-none"
                      />
                      <p className="text-[11px] text-on-surface-variant mt-1">
                        {t(
                          "admin.field_support_email_hint",
                          "Hiển thị cho người dùng tại màn hình chờ duyệt để liên hệ Super Admin."
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div className="pt-4 border-t border-surface-container-high/60 flex items-center justify-between gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsForm({
                          app_title: "TGL Solutions RAG Pro",
                          app_subtitle: "RAG Studio Enterprise",
                          logo_url: "/logo.svg",
                          logo_icon_url: "/logo-icon.svg",
                          allowed_domains: ["tgl-sol.com", "tgl-sol.net"],
                          support_email: "superadmin@tgl-sol.com",
                        });
                      }}
                      className="px-3.5 py-2 rounded-lg text-xs font-medium text-on-surface-variant hover:bg-surface-container-high transition-colors cursor-pointer"
                    >
                      {t("admin.btn_reset_defaults", "Khôi phục mặc định")}
                    </button>

                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="h-10 px-5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs sm:text-sm font-semibold transition-all shadow-xs flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      {savingSettings ? (
                        <>
                          <span className="material-symbols-outlined animate-spin text-[18px]">
                            progress_activity
                          </span>
                          <span>{t("admin.saving_settings", "Đang lưu cấu hình...")}</span>
                        </>
                      ) : (
                        <>
                          <span className="material-symbols-outlined text-[18px]">save</span>
                          <span>{t("admin.btn_save_settings", "Lưu thay đổi Cấu hình")}</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      {/* EDIT / APPROVE MODAL */}
      {isModalOpen && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-xl border border-outline-variant/30 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container-high pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[18px]">manage_accounts</span>
                </div>
                <div>
                  <h3 className="font-headline-sm text-sm font-bold text-on-surface">
                    {selectedUser.approval_status === "pending"
                      ? t("admin.modal_approve_title", "Phê duyệt & Phân quyền Tài khoản")
                      : t("admin.modal_edit_title", "Chỉnh sửa Vai trò Người dùng")}
                  </h3>
                  <span className="text-[11px] text-on-surface-variant font-code-sm">
                    {selectedUser.email}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">
                  {t("admin.modal_role_label", "Vai trò hệ thống gán cho người dùng")}
                </label>
                <select
                  value={modalRole}
                  onChange={(e) => setModalRole(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                >
                  <option value="Viewer">
                    {t("admin.role_opt_viewer", "Viewer (Chỉ xem tài liệu & Chat)")}
                  </option>
                  <option value="Member">
                    {t("admin.role_opt_member", "Member (Được upload & reindex tài liệu)")}
                  </option>
                  <option value="Admin">
                    {t("admin.role_opt_admin", "Admin (Quản trị dự án & thành viên)")}
                  </option>
                  <option value="Super Admin">
                    {t("admin.role_opt_super_admin", "Super Admin (Toàn quyền quản trị hệ thống)")}
                  </option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-on-surface block mb-1">
                  {t("admin.modal_dept_label", "Phòng ban / Đơn vị")}
                </label>
                <input
                  value={modalDept}
                  onChange={(e) => setModalDept(e.target.value)}
                  placeholder={t("admin.modal_dept_placeholder", "Cloud Solutions Department")}
                  className="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-surface-container-high">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high"
                >
                  {t("common.cancel", "Hủy")}
                </button>
                <button
                  type="submit"
                  disabled={isProcessing}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary-container disabled:opacity-50"
                >
                  {isProcessing
                    ? t("common.saving", "Đang lưu...")
                    : selectedUser.approval_status === "pending"
                    ? t("admin.btn_confirm_approve", "Xác nhận phê duyệt")
                    : t("common.save", "Lưu thay đổi")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

export default function AdminPage() {
  return (
    <AppShell>
      <PageAccessGuard requireAdmin>
        <AdminPageContent />
      </PageAccessGuard>
    </AppShell>
  );
}
