"use client";

import { useState, useEffect } from "react";
import { Dropdown, type MenuProps } from "antd";
import { useTranslation } from "react-i18next";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { getProjectStats, getGlobalStats } from "@/modules/projects/api/projectApi";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { setCreateProjectModalOpen, setLanguage } from "@/modules/shared/store/uiSlice";

export function TopBar() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { projects, activeProjectId, activeProject, switchProject } = useProjects();
  const currentLang = useAppSelector((state) => state.ui.language);
  const [chunkCount, setChunkCount] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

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
    <header className="fixed top-0 left-60 right-0 h-16 bg-surface-container-lowest z-40 px-space-lg shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-b border-outline-variant/30 flex items-center justify-between gap-space-md">
      {/* Left: Project selector & breadcrumb */}
      <div className="flex items-center gap-space-md min-w-0">
        <Dropdown menu={{ items: projectMenuItems }} trigger={["click"]}>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container-high cursor-pointer transition-colors border border-outline-variant/30">
            <span className="material-symbols-outlined text-primary text-[18px]">source_environment</span>
            <div className="flex flex-col text-left">
              <span className="font-label-sm text-[13px] text-on-surface font-semibold truncate max-w-[260px]" suppressHydrationWarning>
                {activeProject
                  ? `${t("topbar.project_prefix", "Dự án:")} ${activeProject.name}`
                  : t("topbar.select_project", "Chọn dự án RAG")}
              </span>
              <span className="font-code-sm text-[10px] text-on-surface-variant font-medium" suppressHydrationWarning>
                {activeProject
                  ? `ID: ${activeProjectId?.slice(0, 8)}`
                  : (mounted ? t("topbar.ready", "Sẵn sàng") : "")}
              </span>
            </div>
            <span className="material-symbols-outlined text-on-surface-variant text-[16px]">expand_more</span>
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
        <div className="flex items-center gap-2 pl-1 border-l border-surface-container-high/60">
          <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-on-primary font-bold text-xs shadow-xs">
            AD
          </div>
          <div className="hidden sm:flex flex-col text-left">
            <span className="font-label-sm text-xs font-semibold text-on-surface">Alex Dang</span>
            <span className="font-code-sm text-[10px] text-on-surface-variant">{t("topbar.role_admin", "Admin")}</span>
          </div>
        </div>
      </div>
    </header>
  );
}
