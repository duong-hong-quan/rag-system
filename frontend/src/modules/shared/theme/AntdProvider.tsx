"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { ConfigProvider, App, theme as antdTheme } from "antd";
import viVN from "antd/locale/vi_VN";
import enUS from "antd/locale/en_US";
import { Provider } from "react-redux";
import { I18nextProvider } from "react-i18next";
import { store, useAppSelector } from "@/modules/shared/store/store";
import i18n from "@/modules/shared/i18n/i18n";
import { useTheme } from "@/modules/shared/theme/ThemeProvider";

function getSystemDarkSnapshot() {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function getSystemDarkServerSnapshot() {
  return false;
}

function subscribeSystemDark(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function AntdContentWrapper({ children }: { children: ReactNode }) {
  const language = useAppSelector((state) => state.ui.language);
  const locale = language === "vi" ? viVN : enUS;
  const { theme: activeTheme } = useTheme();

  const systemDark = useSyncExternalStore(
    subscribeSystemDark,
    getSystemDarkSnapshot,
    getSystemDarkServerSnapshot
  );

  const isDark =
    activeTheme === "dark" ? true : activeTheme === "light" ? false : systemDark;

  return (
    <ConfigProvider
      locale={locale}
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: "#1677ff",
          colorInfo: "#1677ff",
          borderRadius: 10,
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
        },
        components: {
          Button: {
            colorPrimary: "#1677ff",
            algorithm: true,
          },
          Card: {
            boxShadowSecondary: isDark
              ? "0 2px 8px rgba(0, 0, 0, 0.45)"
              : "0 2px 8px rgba(0, 0, 0, 0.06)",
          },
        },
      }}
    >
      <App>{children}</App>
    </ConfigProvider>
  );
}

export function AntdProvider({ children }: { children: ReactNode }) {
  return (
    <Provider store={store}>
      <I18nextProvider i18n={i18n}>
        <AntdContentWrapper>{children}</AntdContentWrapper>
      </I18nextProvider>
    </Provider>
  );
}
