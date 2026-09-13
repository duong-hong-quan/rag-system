"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslation } from "react-i18next";

interface NavConfig {
  key: "dashboard" | "documents" | "members" | "playground" | "settings";
  href: string;
  matchPaths: string[];
  icon: string;
  badge?: string;
}

const NAV_CONFIGS: NavConfig[] = [
  {
    key: "dashboard",
    href: "/",
    matchPaths: ["/", "/dashboard"],
    icon: "dashboard",
  },
  {
    key: "documents",
    href: "/ingest",
    matchPaths: ["/ingest", "/documents"],
    icon: "folder_data",
  },
  {
    key: "members",
    href: "/members",
    matchPaths: ["/members"],
    icon: "badge",
  },
  {
    key: "playground",
    href: "/chat",
    matchPaths: ["/chat", "/playground"],
    icon: "smart_toy",
  },
  {
    key: "settings",
    href: "/settings",
    matchPaths: ["/settings"],
    icon: "tune",
  },
];

export function Sidebar() {
  const pathname = usePathname();
  const { t } = useTranslation();

  const isCurrentActive = (item: NavConfig) => {
    if (item.href === "/") {
      return pathname === "/" || pathname === "/dashboard";
    }
    return item.matchPaths.some((p) => pathname.startsWith(p));
  };

  return (
    <aside className="fixed left-0 top-0 h-full w-60 bg-surface-container-lowest z-50 flex flex-col shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-r border-outline-variant/30">
      {/* Brand Header */}
      <div className="h-16 flex items-center px-space-md gap-space-sm bg-surface-container-lowest border-b border-surface-container-high/50">
        <svg className="h-8 w-8 shrink-0" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect width="40" height="40" rx="8" fill="#1677FF" />
          <path
            d="M12 14C12 12.8954 12.8954 12 14 12H22L28 18V26C28 27.1046 27.1046 28 26 28H14C12.8954 28 12 27.1046 12 26V14Z"
            fill="white"
            fillOpacity="0.2"
          />
          <path d="M22 12V18H28" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="17" cy="23" r="2.5" fill="#BAE0FF" />
          <circle cx="23" cy="21" r="2" fill="#FFFFFF" />
          <circle cx="21" cy="27" r="1.5" fill="#BAE0FF" />
          <path d="M17 23L23 21M17 23L21 27" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-space-xs">
            <span className="font-headline-sm text-[16px] text-on-surface tracking-tight font-bold truncate">
              {t("app.title", "NexusRAG")}
            </span>
            <span className="font-code-sm text-[10px] px-1.5 py-0.5 bg-primary-fixed text-on-primary-fixed rounded font-semibold uppercase">
              Pro
            </span>
          </div>
          <span className="font-body-sm text-[11px] text-on-surface-variant truncate">
            {t("nav.studio_subtitle", "RAG Studio Enterprise")}
          </span>
        </div>
      </div>

      {/* Tenant Indicator */}
      <div className="px-space-md py-space-sm">
        <div className="flex items-center gap-1.5 px-space-sm py-1.5 rounded-lg bg-surface-container-low text-on-surface-variant font-code-sm text-xs border border-outline-variant/20">
          <span className="material-symbols-outlined text-primary text-[14px]">verified_user</span>
          <span className="truncate font-medium">{t("nav.tenant", "Tenant: Org-Acme-RAG")}</span>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-space-sm py-space-xs flex flex-col gap-1 overflow-y-auto">
        {NAV_CONFIGS.map((item) => {
          const active = isCurrentActive(item);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all ${
                active
                  ? "bg-primary-container text-on-primary-container font-medium shadow-xs"
                  : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
              }`}
            >
              <span className={`material-symbols-outlined text-[18px] ${active ? "text-white" : "text-outline"}`}>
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
              <span className="font-code-sm text-[10px] text-on-surface-variant uppercase tracking-wider font-semibold" suppressHydrationWarning>
                {t("nav.system_status", "NexusRAG Core")}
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
  );
}
