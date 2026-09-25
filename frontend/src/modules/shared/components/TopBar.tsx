"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import { Dropdown, type MenuProps } from "antd";
import { useTranslation } from "react-i18next";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { getProjectStats, getGlobalStats } from "@/modules/projects/api/projectApi";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { setCreateProjectModalOpen, setLanguage, toggleMobileSidebar } from "@/modules/shared/store/uiSlice";
import { logout } from "@/modules/auth/store/authSlice";

const emptySubscribe = () => () => {};

export function TopBar() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { projects, activeProjectId, activeProject, switchProject } = useProjects();
  const currentLang = useAppSelector((state) => state.ui.language);
  const { user, isAuthenticated } = useAppSelector((state) => state.auth);
  const [chunkCount, setChunkCount] = useState<number | null>(null);
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  useEffect(() => {
    let isMounted = true;
    const fetchStats = async () => {
      try {
        if (activeProjectId) {
          const stats = await getProjectStats(activeProjectId);
          if (isMounted) setChunkCount(stats.total_chunks);
        } else {
          const stats = await getGlobalStats();
          if (isMounted) setChunkCount(stats.total_chunks);
        }
      } catch {
        // Silent fallback
      }
    };
    fetchStats();
    const interval = setInterval(fetchStats, 20000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [activeProjectId]);

  const toggleLanguage = (lang: "vi" | "en") => {
    dispatch(setLanguage(lang));
    i18n.changeLanguage(lang);
  };

  const projectMenuItems: MenuProps["items"] = [
    ...projects.map((p) => ({
      key: p.id,
      label: (
        <div className="flex flex-col py-1">
          <span className="font-semibold text-sm text-on-surface">{p.name}</span>
          <span className="text-[11px] font-code-sm text-on-surface-variant">{p.id}</span>
        </div>
      ),
      onClick: () => switchProject(p.id),
    })),
    {
      type: "divider",
    },
    {
      key: "new-project",
      label: (
        <div className="flex items-center gap-1.5 text-primary font-medium py-1">
          <span className="material-symbols-outlined text-[16px]">add_circle</span>
          <span>{t("topbar.create_project", "+ Tạo dự án RAG mới")}</span>
        </div>
      ),
      onClick: () => dispatch(setCreateProjectModalOpen(true)),
    },
  ];

  return (
    <header className="fixed top-0 left-0 lg:left-60 right-0 h-16 bg-surface-container-lowest z-40 px-3 sm:px-space-md lg:px-space-lg shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-b border-outline-variant/30 flex items-center justify-between gap-2 sm:gap-space-md">
      {/* Left: Hamburger menu (mobile/tablet) & Project selector & breadcrumb */}
      <div className="flex items-center gap-2 sm:gap-space-md min-w-0">
        <button
          onClick={() => dispatch(toggleMobileSidebar())}
          className="p-1.5 -ml-1 rounded-lg text-on-surface-variant hover:bg-surface-container-high lg:hidden shrink-0 flex items-center justify-center transition-colors"
          aria-label="Mở danh mục điều hướng"
        >
          <span className="material-symbols-outlined text-[24px]">menu</span>
        </button>

        <Dropdown menu={{ items: projectMenuItems }} trigger={["click"]}>
          <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container-high cursor-pointer transition-colors border border-outline-variant/30 max-w-[200px] sm:max-w-[280px] md:max-w-[360px]">
            <span className="material-symbols-outlined text-primary text-[18px] shrink-0">source_environment</span>
            <div className="flex flex-col text-left min-w-0">
              <span className="font-label-sm text-xs sm:text-[13px] text-on-surface font-semibold truncate max-w-[120px] sm:max-w-[190px] md:max-w-[260px]" suppressHydrationWarning>
                {activeProject
                  ? `${t("topbar.project_prefix", "Dự án:")} ${activeProject.name}`
                  : t("topbar.select_project", "Chọn dự án RAG")}
              </span>
              <span className="font-code-sm text-[10px] text-on-surface-variant font-medium truncate" suppressHydrationWarning>
                {activeProject
                  ? `ID: ${activeProjectId?.slice(0, 8)}`
                  : (mounted ? t("topbar.ready", "Sẵn sàng") : "")}
              </span>
            </div>
            <span className="material-symbols-outlined text-on-surface-variant text-[16px] shrink-0">expand_more</span>
          </div>
        </Dropdown>

        <div className="hidden xl:flex items-center gap-1.5 font-body-sm text-xs text-on-surface-variant">
          <span className="hover:text-on-surface cursor-pointer">{t("topbar.kb_breadcrumb", "Knowledge Base")}</span>
          <span>/</span>
          <span className="hover:text-on-surface cursor-pointer">{t("topbar.cs_breadcrumb", "Customer Service")}</span>
          <span>/</span>
          <span className="text-on-surface font-medium">{t("topbar.workspace_breadcrumb", "Workspace")}</span>
        </div>
      </div>

      {/* Right: Quick search, Index stats, notifications, profile */}
      <div className="flex items-center gap-3">
        {/* Quick Search */}
        <div className="relative hidden md:flex items-center">
          <span className="material-symbols-outlined absolute left-2.5 text-outline text-[16px]">search</span>
          <input
            className="pl-8 pr-12 py-1.5 bg-surface-container-low rounded-lg font-body-sm text-xs text-on-surface placeholder:text-outline border border-outline-variant/20 focus:outline-none focus:ring-1 focus:ring-primary w-64 transition-all"
            placeholder={t("topbar.quick_search_placeholder", "Tìm kiếm nhanh kiến thức... (Ctrl+K)")}
            type="text"
          />
          <span className="font-code-sm text-[10px] px-1.5 py-0.5 bg-surface-container-high text-on-surface-variant rounded absolute right-1.5 font-medium">
            ⌘K
          </span>
        </div>

        {/* Index Chunks Badge */}
        <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 bg-surface-container-low rounded-lg font-code-sm text-xs text-on-surface-variant border border-outline-variant/20 shadow-xs">
          <span className="material-symbols-outlined text-primary text-[14px]">database</span>
          <span>
            {chunkCount !== null
              ? t("topbar.index_chunks_dynamic", {
                  count: chunkCount.toLocaleString(),
                  defaultValue: `Index: ${chunkCount.toLocaleString()} chunks`,
                })
              : t("topbar.index_chunks_loading", "Index: đang tải...")}
          </span>
        </div>

        {/* Language selector */}
        <Dropdown
          menu={{
            items: [
              { key: "vi", label: "Tiếng Việt (VI)", onClick: () => toggleLanguage("vi") },
              { key: "en", label: "English (EN)", onClick: () => toggleLanguage("en") },
            ],
          }}
          placement="bottomRight"
        >
          <button className="px-2 py-1 rounded-lg text-on-surface-variant hover:bg-surface-container-high text-xs font-code-sm font-semibold border border-outline-variant/20">
            {currentLang.toUpperCase()}
          </button>
        </Dropdown>

        {/* Notifications */}
        <button
          className="relative p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
          title={t("topbar.notifications_tooltip", "Thông báo hệ thống")}
        >
          <span className="material-symbols-outlined text-[20px]">notifications</span>
          <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-error"></span>
        </button>

        {/* Documentation link */}
        <button
          className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors hidden sm:inline-flex"
          title={t("topbar.docs_tooltip", "Tài liệu hướng dẫn RAG Studio")}
        >
          <span className="material-symbols-outlined text-[20px]">menu_book</span>
        </button>

        {/* User Profile */}
        {isAuthenticated && user ? (
          <Dropdown
            menu={{
              items: [
                {
                  key: "user-info",
                  label: (
                    <div className="py-1 px-1 flex flex-col min-w-[160px]">
                      <span className="font-semibold text-xs text-on-surface">{user.name}</span>
                      <span className="font-code-sm text-[11px] text-on-surface-variant truncate">{user.email}</span>
                      <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-primary">
                        <span className="h-1.5 w-1.5 rounded-full bg-primary"></span>
                        @{user.domain}
                      </span>
                    </div>
                  ),
                  disabled: true,
                },
                { type: "divider" },
                {
                  key: "logout",
                  danger: true,
                  icon: <span className="material-symbols-outlined text-[16px]">logout</span>,
                  label: "Đăng xuất",
                  onClick: () => {
                    dispatch(logout());
                    window.location.href = "/login";
                  },
                },
              ],
            }}
            placement="bottomRight"
          >
            <button className="flex items-center gap-2 pl-1 border-l border-surface-container-high/60 cursor-pointer hover:opacity-85 transition-opacity">
              {user.avatar ? (
                <img
                  src={user.avatar}
                  alt={user.name}
                  className="w-8 h-8 rounded-full object-cover border border-outline-variant/30 shadow-xs"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-on-primary font-bold text-xs shadow-xs">
                  {user.name
                    ? user.name
                        .split(" ")
                        .slice(-2)
                        .map((w) => w[0]?.toUpperCase())
                        .join("")
                    : "TG"}
                </div>
              )}
              <div className="hidden sm:flex flex-col text-left max-w-[120px]">
                <span className="font-label-sm text-xs font-semibold text-on-surface truncate">{user.name}</span>
                <span className="font-code-sm text-[10px] text-on-surface-variant truncate">{user.role}</span>
              </div>
            </button>
          </Dropdown>
        ) : (
          <a
            href="/login"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-container transition-colors shadow-xs"
          >
            <span className="material-symbols-outlined text-[16px]">login</span>
            <span>Đăng nhập</span>
          </a>
        )}
      </div>
    </header>
  );
}
