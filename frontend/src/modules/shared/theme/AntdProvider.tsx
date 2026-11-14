"use client";
import { useEffect, type ReactNode } from "react";
import { ConfigProvider, App, theme as antdTheme } from "antd";
import viVN from "antd/locale/vi_VN";
import enUS from "antd/locale/en_US";
import { Provider } from "react-redux";
import { I18nextProvider } from "react-i18next";
import { store, useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { setLanguage, LANGUAGE_STORAGE_KEY } from "@/modules/shared/store/uiSlice";
import i18n from "@/modules/shared/i18n/i18n";
import { useTheme } from "@/modules/shared/theme/ThemeProvider";

function AntdContentWrapper({ children }: { children: ReactNode }) {
  const dispatch = useAppDispatch();
  const language = useAppSelector((state) => state.ui.language);
  const locale = language === "vi" ? viVN : enUS;
  const { resolvedTheme } = useTheme();

  const isDark = resolvedTheme === "dark";
  const primaryColor = isDark ? "#3b82f6" : "#0057c2";

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if ((stored === "vi" || stored === "en") && stored !== i18n.language) {
        dispatch(setLanguage(stored));
        void i18n.changeLanguage(stored);
      }
    } catch {
      // Ignore storage errors
    }
  }, [dispatch]);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = language;
    }
    if (i18n.language !== language) {
      void i18n.changeLanguage(language);
    }
  }, [language]);

  return (
    <ConfigProvider
      locale={locale}
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: primaryColor,
          colorInfo: primaryColor,
          colorBgElevated: isDark ? "#141923" : "#ffffff",
          colorBgContainer: isDark ? "#141923" : "#ffffff",
          borderRadius: 10,
          fontFamily:
            "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        },
        components: {
          Button: {
            colorPrimary: primaryColor,
            algorithm: true,
          },
          Card: {
            boxShadowSecondary: isDark
              ? "0 2px 8px rgba(0, 0, 0, 0.45)"
              : "0 2px 8px rgba(15, 23, 42, 0.06)",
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
