"use client";

import { Dropdown } from "antd";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/modules/shared/theme/ThemeProvider";
import type { ThemeMode } from "@/modules/shared/theme/tokens";

export function ThemeToggle() {
  const { t } = useTranslation();
  const { theme, resolvedTheme, setTheme } = useTheme();

  const activeIcon =
    theme === "system"
      ? "contrast"
      : resolvedTheme === "dark"
      ? "dark_mode"
      : "light_mode";

  const items: { key: ThemeMode; label: string; icon: string }[] = [
    { key: "light", label: t("topbar.theme_light", "Giao diện Sáng"), icon: "light_mode" },
    { key: "dark", label: t("topbar.theme_dark", "Giao diện Tối"), icon: "dark_mode" },
    { key: "system", label: t("topbar.theme_system", "Theo hệ thống"), icon: "contrast" },
  ];

  return (
    <Dropdown
      trigger={["click"]}
      placement="bottomRight"
      menu={{
        selectedKeys: [theme],
        items: items.map((opt) => ({
          key: opt.key,
          icon: <span aria-hidden="true" className="material-symbols-outlined text-[16px]">{opt.icon}</span>,
          label: <span className="text-xs font-medium">{opt.label}</span>,
          onClick: () => setTheme(opt.key),
        })),
      }}
    >
      <button
        type="button"
        data-testid="theme-toggle"
        aria-label={t("topbar.toggle_theme", "Chuyển đổi giao diện Sáng/Tối")}
        title={t("topbar.toggle_theme", "Chuyển đổi giao diện Sáng/Tối")}
        className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface border border-outline-variant/20 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
      >
        <span className="material-symbols-outlined text-[18px]">{activeIcon}</span>
      </button>
    </Dropdown>
  );
}
