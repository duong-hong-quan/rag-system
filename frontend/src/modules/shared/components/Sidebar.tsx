"use client";
import { useEffect, useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslation } from "react-i18next";

import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { setMobileSidebarOpen, setSystemConfig } from "@/modules/shared/store/uiSlice";
import { getAuthConfig } from "@/modules/auth/api/authApi";
import { useCan } from "@/modules/shared/auth/PermissionContext";
import type { PermissionAction } from "@/modules/shared/auth/permissions";

interface NavConfig {
  key: "dashboard" | "documents" | "members" | "playground" | "settings" | "admin";
  href: string;
  matchPaths: string[];
  icon: string;
  badge?: string;
  requiredActions?: PermissionAction[];
}

const NAV_CONFIGS: NavConfig[] = [
  {
    key: "dashboard",
    href: "/",
    matchPaths: ["/", "/dashboard"],
    icon: "dashboard",
    requiredActions: ["project:read"],
  },
  {
    key: "documents",
    href: "/documents",
    matchPaths: ["/documents", "/ingest"],
    icon: "folder_data",
    requiredActions: ["document:read", "document:create"],
  },
  {
    key: "members",
    href: "/members",
    matchPaths: ["/members"],
    icon: "badge",
    requiredActions: ["member:read", "member:invite", "member:update_role"],
  },
  {
    key: "playground",
    href: "/chat",
    matchPaths: ["/chat", "/playground"],
    icon: "smart_toy",
    requiredActions: ["rag:query"],
  },
  {
    key: "settings",
    href: "/settings",
    matchPaths: ["/settings"],
    icon: "tune",
    requiredActions: ["project:update", "openproject:config", "openproject:sync"],
  },
];

export function Sidebar() {
  const pathname = usePathname();
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const mobileOpen = useAppSelector((state) => state.ui.mobileSidebarOpen);
  const user = useAppSelector((state) => state.auth.user);
  const systemConfig = useAppSelector((state) => state.ui.systemConfig);
  const { can, isGlobalAdmin, loading, actions } = useCan();

  useEffect(() => {
    if (!systemConfig) {
      getAuthConfig()
        .then((cfg) => {
          dispatch(setSystemConfig(cfg));
        })
        .catch(() => {});
    }
  }, [dispatch, systemConfig]);

  const hasAdminAccess = useMemo(() => {
    return (
      isGlobalAdmin ||
      user?.role === "Super Admin" ||
      user?.role === "Admin" ||
      user?.email === "superadmin@tgl-sol.com" ||
      can(
        [
          "system:user_manage",
          "system:user_approve",
          "system:audit_read",
          "system:policy_manage",
          "system:settings_edit",
        ],
        "any"
      )
    );
  }, [isGlobalAdmin, user, can]);

  const navItems = useMemo(() => {
    const items = NAV_CONFIGS.filter((item) => {
      // Global admins have access to all modules
      if (isGlobalAdmin) return true;
      if (!item.requiredActions || item.requiredActions.length === 0) return true;
      // While permissions are loading for the first time for a non-admin, keep items visible to prevent layout shift
      if (loading && actions.length === 0) return true;
      // Check if user has ANY of the required actions according to the active security matrix
      return can(item.requiredActions, "any");
    });

    if (hasAdminAccess) {
      items.push({
        key: "admin",
        href: "/admin",
        matchPaths: ["/admin"],
        icon: "admin_panel_settings",
      });
    }
    return items;
  }, [isGlobalAdmin, loading, actions, can, hasAdminAccess]);

  const isCurrentActive = (item: NavConfig) => {
    if (item.href === "/") {
      return pathname === "/" || pathname === "/dashboard";
    }
    return item.matchPaths.some((p) => pathname.startsWith(p));
  };

  const handleNavClick = () => {
    if (mobileOpen) {
      dispatch(setMobileSidebarOpen(false));
    }
  };

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden backdrop-blur-xs transition-opacity"
          onClick={() => dispatch(setMobileSidebarOpen(false))}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed left-0 top-0 h-full w-60 bg-surface-container-lowest z-50 flex flex-col shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-r border-outline-variant/30 transition-transform duration-300 ease-in-out lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center px-space-md justify-between bg-surface-container-lowest border-b border-surface-container-high/50">
          <Link
            href="/"
            onClick={handleNavClick}
            className="flex items-center gap-2 min-w-0"
            title={systemConfig?.app_title || "TGL Solutions RAG Pro"}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={systemConfig?.logo_url || "/logo.svg"}
              alt={systemConfig?.app_title || "Logo"}
              width={142}
              height={28}
              className="h-7 w-auto max-w-[142px] shrink-0 object-contain"
            />
            <span className="font-code-sm text-[9px] px-1.5 py-0.5 bg-primary text-on-primary rounded font-bold uppercase tracking-wider shrink-0 shadow-2xs">
              {t("nav.pro_badge", "RAG PRO")}
            </span>
          </Link>
          <button
            onClick={() => dispatch(setMobileSidebarOpen(false))}
            className="p-1 rounded-lg text-on-surface-variant hover:bg-surface-container-high lg:hidden"
            aria-label={t("common.close_menu", "Đóng menu")}
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Tenant Indicator */}
        <div className="px-space-md py-space-sm">
          <div className="flex items-center gap-1.5 px-space-sm py-1.5 rounded-lg bg-surface-container-low text-on-surface-variant font-code-sm text-xs border border-outline-variant/20">
            <span className="material-symbols-outlined text-primary text-[14px]">verified_user</span>
            <span className="truncate font-medium">{t("nav.tenant", "TGL Solutions RAG")}</span>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-space-sm py-space-xs flex flex-col gap-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = isCurrentActive(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={handleNavClick}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all ${
                  active
                    ? "bg-primary-container text-on-primary-container font-medium shadow-xs"
                    : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                }`}
              >
                <span className={`material-symbols-outlined text-[18px] ${active ? "text-on-primary-container" : "text-outline"}`}>
                  {item.icon}
                </span>
                <span className="truncate">{t(`nav.${item.key}`)}</span>
                {item.badge && (
                  <span className="ml-auto text-[10px] font-code-sm px-1.5 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* System Status Footer */}
        <div className="p-space-md bg-surface-container-lowest border-t border-surface-container-high/40">
          <div className="flex items-center justify-between p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/30">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[18px]">dns</span>
              <div className="flex flex-col">
                <span
                  className="font-code-sm text-[10px] text-on-surface-variant uppercase tracking-wider font-semibold"
                  suppressHydrationWarning
                >
                  {t("nav.system_status", "TGL Solutions Core")}
                </span>
                <span className="font-code-sm text-[11px] font-bold text-primary" suppressHydrationWarning>
                  {t("nav.system_ready", "ONLINE")}
                </span>
              </div>
            </div>
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-primary"></span>
            </span>
          </div>
        </div>
      </aside>
    </>
  );
}
