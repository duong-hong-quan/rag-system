"use client";

import { useState, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { Dropdown } from "antd";
import { useTranslation } from "react-i18next";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { ProjectDropdown } from "@/modules/projects/components/ProjectDropdown";
import { NotificationPopover } from "@/modules/notifications/components/NotificationPopover";
import { getProjectStats, getGlobalStats } from "@/modules/projects/api/projectApi";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { setLanguage, toggleMobileSidebar } from "@/modules/shared/store/uiSlice";
import { logout } from "@/modules/auth/store/authSlice";
import { logoutUser } from "@/modules/auth/api/authApi";
import { Breadcrumb, type BreadcrumbItem } from "./Breadcrumb";
import { ThemeToggle } from "./ThemeToggle";

const emptySubscribe = () => () => {};

export function TopBar() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const pathname = usePathname();
  const dispatch = useAppDispatch();
  const { activeProjectId, activeProject } = useProjects();
  const currentLang = useAppSelector((state) => state.ui.language);
  const { user, isAuthenticated } = useAppSelector((state) => state.auth);
  const [chunkCount, setChunkCount] = useState<number | null>(null);
  const [quickSearch, setQuickSearch] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  // Global shortcut Ctrl+K / Cmd+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleSearchSubmit = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      const term = quickSearch.trim();
      if (term) {
        router.push(`/documents?q=${encodeURIComponent(term)}`);
      } else if (pathname.startsWith("/documents")) {
        router.push("/documents");
      }
    }
  };

  const topBarBreadcrumbs = useMemo(() => {
    const items: BreadcrumbItem[] = [
      { label: t("common.home", "Trang chủ"), href: "/", icon: "home" },
    ];

    if (pathname === "/" || pathname === "/dashboard") {
      items.push({
        label: activeProject?.name || t("nav.dashboard", "Tổng quan dự án"),
      });
      return items;
    }

    if (activeProject) {
      items.push({
        label: activeProject.name,
        href: "/",
      });
    }

    if (pathname.startsWith("/documents") || pathname.startsWith("/ingest")) {
      items.push({
        label: t("nav.documents", "Kho tài liệu & Files"),
        href: "/documents",
      });
    } else if (pathname.startsWith("/chat") || pathname.startsWith("/playground")) {
      items.push({
        label: t("nav.playground", "Trợ lý Chat RAG"),
        href: "/chat",
      });
    } else if (pathname.startsWith("/members")) {
      items.push({
        label: t("nav.members", "Thành viên & Quyền Tag"),
        href: "/members",
      });
    } else if (pathname.startsWith("/settings")) {
      items.push({
        label: t("nav.settings", "Cài đặt Index & Vector DB"),
        href: "/settings",
      });
    } else if (pathname.startsWith("/admin")) {
      items.push({
        label: t("nav.admin", "Quản trị hệ thống"),
        href: "/admin",
      });
    }

    return items;
  }, [pathname, activeProject, t]);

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

  return (
    <header className="fixed top-0 left-0 lg:left-60 right-0 h-16 bg-surface-container-lowest z-40 px-3 sm:px-space-md lg:px-space-lg shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-b border-outline-variant/30 flex items-center justify-between gap-2 sm:gap-space-md">
      {/* Left: Hamburger menu (mobile/tablet), Project selector & ultra-wide breadcrumb */}
      <div className="flex items-center gap-2 sm:gap-space-md min-w-0 flex-1">
        <button
          onClick={() => dispatch(toggleMobileSidebar())}
          className="p-1.5 -ml-1 rounded-lg text-on-surface-variant hover:bg-surface-container-high lg:hidden shrink-0 flex items-center justify-center transition-colors"
          aria-label={t("common.open_nav", "Mở danh mục điều hướng")}
        >
          <span className="material-symbols-outlined text-[24px]">menu</span>
        </button>

        <ProjectDropdown mounted={mounted} />

        <div className="hidden 2xl:flex items-center min-w-0 pl-1 overflow-hidden">
          <Breadcrumb items={topBarBreadcrumbs} nowrap />
        </div>
      </div>

      {/* Right: Quick search, Index stats, theme, language, notifications, profile */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {/* Quick Search */}
        <div className="relative hidden md:flex items-center">
          <span className="material-symbols-outlined absolute left-2.5 text-outline text-[16px]">search</span>
          <input
            ref={searchInputRef}
            data-testid="topbar-quick-search"
            value={quickSearch}
            onChange={(e) => setQuickSearch(e.target.value)}
            onKeyDown={handleSearchSubmit}
            aria-label={t("topbar.quick_search_placeholder", "Tìm kiếm nhanh tài liệu... (Ctrl+K)")}
            className="pl-8 pr-11 py-1.5 bg-surface-container-low rounded-lg font-body-sm text-xs text-on-surface placeholder:text-outline border border-outline-variant/20 focus:outline-none focus:ring-1 focus:ring-primary w-48 lg:w-56 xl:w-64 transition-all"
            placeholder={t("topbar.quick_search_placeholder", "Tìm kiếm nhanh tài liệu... (Ctrl+K)")}
            type="text"
          />
          <span className="font-code-sm text-[10px] px-1.5 py-0.5 bg-surface-container-high text-on-surface-variant rounded absolute right-1.5 font-medium pointer-events-none">
            ⌘K
          </span>
        </div>

        {/* Index Chunks Badge */}
        <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 bg-surface-container-low rounded-lg font-code-sm text-xs text-on-surface-variant border border-outline-variant/20 shadow-xs whitespace-nowrap shrink-0">
          <span className="material-symbols-outlined text-primary text-[14px] shrink-0">database</span>
          <span className="whitespace-nowrap">
            {chunkCount !== null
              ? t("topbar.index_chunks_dynamic", {
                  count: chunkCount.toLocaleString(),
                  defaultValue: `Index: ${chunkCount.toLocaleString()} chunks`,
                })
              : t("topbar.index_chunks_loading", "Index: đang tải...")}
          </span>
        </div>

        {/* Theme Switcher */}
        <ThemeToggle />

        {/* Language selector */}
        <Dropdown
          trigger={["click"]}
          menu={{
            selectedKeys: [currentLang],
            items: [
              {
                key: "vi",
                label: t("topbar.lang_vi", "Tiếng Việt (VI)"),
                onClick: () => toggleLanguage("vi"),
              },
              {
                key: "en",
                label: t("topbar.lang_en", "English (EN)"),
                onClick: () => toggleLanguage("en"),
              },
            ],
          }}
          placement="bottomRight"
        >
          <button
            type="button"
            data-testid="language-switcher"
            aria-label={t("topbar.switch_language", "Chuyển ngôn ngữ")}
            className="px-2 py-1 rounded-lg text-on-surface-variant hover:bg-surface-container-high text-xs font-code-sm font-semibold border border-outline-variant/20 cursor-pointer whitespace-nowrap"
          >
            {currentLang.toUpperCase()}
          </button>
        </Dropdown>

        {/* Notifications */}
        <NotificationPopover />

        {/* Document Repository Shortcut */}
        <Link
          href="/documents"
          className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors hidden sm:inline-flex items-center justify-center"
          title={t("topbar.docs_tooltip", "Kho tài liệu dự án")}
          aria-label={t("topbar.docs_tooltip", "Kho tài liệu dự án")}
        >
          <span className="material-symbols-outlined text-[20px]">menu_book</span>
        </Link>

        {/* User Profile */}
        {isAuthenticated && user ? (
          <Dropdown
            trigger={["click"]}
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
                  label: t("topbar.logout", "Đăng xuất"),
                  onClick: async () => {
                    try {
                      await logoutUser();
                    } catch (err) {
                      console.warn("Logout error:", err);
                    }
                    dispatch(logout());
                    router.push("/login");
                  },
                },
              ],
            }}
            placement="bottomRight"
          >
            <button
              type="button"
              className="flex items-center gap-2 pl-2 border-l border-outline-variant/30 cursor-pointer hover:opacity-85 transition-opacity"
            >
              {user.avatar ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={user.avatar}
                  alt={user.name}
                  className="w-8 h-8 rounded-full object-cover border border-outline-variant/30 shadow-xs shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-on-primary font-bold text-xs shadow-xs shrink-0">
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
          <Link
            href="/login"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container transition-colors shadow-xs whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px]">login</span>
            <span>{t("topbar.login", "Đăng nhập")}</span>
          </Link>
        )}
      </div>
    </header>
  );
}
