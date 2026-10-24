"use client";

import { useEffect, useState, Suspense, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { useTranslation } from "react-i18next";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { logout, setCredentials } from "@/modules/auth/store/authSlice";
import { setSystemConfig } from "@/modules/shared/store/uiSlice";
import { getAuthConfig, loginLocal, loginWithGoogle } from "@/modules/auth/api/authApi";
import type { AuthConfig } from "@/modules/auth/types";

declare global {
  interface Window {
    google?: any;
  }
}

function LoginContent() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const { isAuthenticated, user } = useAppSelector((state) => state.auth);

  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loginMode, setLoginMode] = useState<"google" | "admin">("google");
  const [pendingApproval, setPendingApproval] = useState<{ message?: string } | null>(null);

  // Local Admin form state
  const [adminUsername, setAdminUsername] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  const googleBtnContainerRef = useRef<HTMLDivElement>(null);
  const redirectUrl = searchParams.get("redirect") || "/";
  const reason = searchParams.get("reason");

  const handleCredentialResponseRef = useRef<(res: any) => void>(() => {});

  // Handle session expiration logout
  useEffect(() => {
    if (reason === "session_expired" && isAuthenticated) {
      dispatch(logout());
    }
  }, [reason, isAuthenticated, dispatch]);

  const effectiveError =
    errorMsg ||
    (reason === "session_expired"
      ? t(
          "auth.session_expired_notice",
          "Phiên làm việc của bạn đã hết hạn bảo mật. Vui lòng đăng nhập lại để tiếp tục."
        )
      : null);

  // Redirect if already authenticated
  useEffect(() => {
    if (isAuthenticated && reason !== "session_expired") {
      if (user?.role === "Super Admin" || user?.role === "Admin") {
        router.replace(redirectUrl === "/" ? "/admin" : redirectUrl);
      } else {
        router.replace(redirectUrl);
      }
    }
  }, [isAuthenticated, redirectUrl, router, user, reason]);

  // Handle Google OAuth Credential Response
  const handleCredentialResponse = useCallback(
    async (response: any) => {
      if (!response?.credential) return;
      setLoading(true);
      setErrorMsg(null);
      setPendingApproval(null);
      try {
        const res = await loginWithGoogle(response.credential);
        dispatch(
          setCredentials({
            user: res.user,
            token: res.access_token,
          })
        );
        if (res.user.role === "Super Admin" || res.user.role === "Admin") {
          router.replace(redirectUrl === "/" ? "/admin" : redirectUrl);
        } else {
          router.replace(redirectUrl);
        }
      } catch (err: any) {
        const msg = err.message || "";
        if (msg.includes("phê duyệt") || msg.includes("chờ Super Admin")) {
          setPendingApproval({ message: msg });
        } else {
          const domainsStr =
            authConfig?.allowed_domains?.map((d) => `@${d}`).join(", ") ||
            "@tgl-sol.com, @tgl-sol.net";
          setErrorMsg(
            msg ||
              t(
                "auth.default_error_dynamic",
                "Xác thực Google thất bại. Vui lòng đăng nhập bằng tài khoản thuộc tên miền: {{domains}}",
                { domains: domainsStr }
              )
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [dispatch, redirectUrl, router, t, authConfig]
  );

  useEffect(() => {
    handleCredentialResponseRef.current = handleCredentialResponse;
  }, [handleCredentialResponse]);

  // Handle Local Super Admin Login
  const handleAdminLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminUsername.trim() || !adminPassword.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    setPendingApproval(null);

    try {
      const res = await loginLocal({
        username: adminUsername.trim(),
        password: adminPassword.trim(),
      });
      dispatch(
        setCredentials({
          user: res.user,
          token: res.access_token,
        })
      );
      if (res.user.role === "Super Admin" || res.user.role === "Admin") {
        router.replace("/admin");
      } else {
        router.replace(redirectUrl);
      }
    } catch (err: any) {
      setErrorMsg(err.message || t("auth.login_failed", "Đăng nhập thất bại"));
    } finally {
      setLoading(false);
    }
  };

  // Fetch auth config once on mount
  useEffect(() => {
    let isMounted = true;
    getAuthConfig()
      .then((cfg) => {
        if (!isMounted) return;
        setAuthConfig(cfg);
        dispatch(setSystemConfig(cfg));
        if (cfg.app_title) {
          document.title = `${cfg.app_title} | Studio Enterprise`;
        }
      })
      .catch((err) => {
        console.warn("Failed to load auth config from backend:", err);
      });

    return () => {
      isMounted = false;
    };
  }, [dispatch]);

  const googleClientId =
    authConfig?.google_client_id ||
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
    "";

  // Initialize Google Identity Services
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !googleClientId ||
      loginMode !== "google" ||
      pendingApproval
    ) {
      return;
    }

    const runInit = () => {
      if (window.google?.accounts?.id) {
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: (res: any) => handleCredentialResponseRef.current(res),
          auto_select: false,
        });

        if (googleBtnContainerRef.current) {
          googleBtnContainerRef.current.innerHTML = "";
          window.google.accounts.id.renderButton(
            googleBtnContainerRef.current,
            {
              type: "standard",
              theme: "outline",
              size: "large",
              shape: "rectangular",
              width: 380,
              text: "signin_with",
              locale: i18n.language || "vi",
            }
          );
        }
      }
    };

    if (window.google?.accounts?.id) {
      runInit();
    } else {
      const existingScript = document.querySelector(
        'script[src="https://accounts.google.com/gsi/client"]'
      );
      if (!existingScript) {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.defer = true;
        script.onload = runInit;
        document.body.appendChild(script);
      } else {
        existingScript.addEventListener("load", runInit);
      }
    }
  }, [googleClientId, loginMode, pendingApproval, i18n.language]);

  const handleManualLoginClick = () => {
    if (window.google?.accounts?.id) {
      window.google.accounts.id.prompt();
    }
  };

  return (
    <div
      className="min-h-screen w-full flex flex-col justify-between items-center py-8 sm:py-12 px-4 relative overflow-hidden font-sans bg-surface-container-lowest"
      style={{
        backgroundImage: "radial-gradient(#CBD5E1 1.2px, transparent 1.2px)",
        backgroundSize: "24px 24px",
      }}
    >
      {/* Subtle soft ambient light glow behind card */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full pointer-events-none"
        style={{
          background:
            "radial-gradient(circle, rgba(219, 234, 254, 0.45) 0%, rgba(248, 250, 252, 0) 70%)",
        }}
      />

      {/* Main Centered Login Card */}
      <div className="my-auto w-full max-w-[540px] bg-surface-container-lowest rounded-2xl border border-outline-variant/30 shadow-xl p-6 sm:p-10 text-center relative z-10">
        {/* Top Logo Container */}
        <div className="mx-auto flex flex-col items-center justify-center mb-4">
          <div className="w-14 h-14 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs flex items-center justify-center p-2.5 overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={authConfig?.logo_icon_url || "/logo-icon.svg"}
              alt={authConfig?.app_title || "Logo"}
              width={40}
              height={40}
              className="w-full h-full object-contain"
            />
          </div>
        </div>

        {/* Brand Title and Subtitle */}
        <h1 className="text-xl sm:text-2xl font-bold text-on-surface tracking-tight">
          {authConfig?.app_title || t("app.title", "TGL Solutions RAG Pro")}
        </h1>
        <p className="text-xs sm:text-sm text-on-surface-variant mt-1.5 max-w-sm mx-auto leading-relaxed">
          {authConfig?.app_subtitle || t("auth.portal_subtitle", "Cổng Xác thực Google Workspace Doanh nghiệp & Kho Tri thức Bảo mật")}
        </p>

        {/* Mode Switcher Tabs */}
        {!pendingApproval && (
          <div className="flex p-1 bg-surface-container-high rounded-xl mt-6 mb-4">
            <button
              type="button"
              onClick={() => {
                setLoginMode("google");
                setErrorMsg(null);
              }}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                loginMode === "google"
                  ? "bg-surface-container-lowest text-on-surface shadow-xs"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[16px] text-primary">account_circle</span>
              <span>{t("auth.tab_google", "Google Workspace")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginMode("admin");
                setErrorMsg(null);
              }}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                loginMode === "admin"
                  ? "bg-surface-container-lowest text-on-surface shadow-xs"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[16px] text-primary">admin_panel_settings</span>
              <span>{t("auth.tab_admin", "Quản trị viên")}</span>
            </button>
          </div>
        )}

        {/* Error Alert Box */}
        {effectiveError && (
          <div className="mt-4 p-3.5 rounded-xl bg-error-container/20 border border-error-container text-on-error-container flex items-start gap-2.5 text-left text-xs animate-fadeIn">
            <span className="material-symbols-outlined text-[18px] shrink-0 text-error mt-0.5">
              error
            </span>
            <div className="space-y-0.5">
              <p className="font-semibold text-error">{t("auth.access_denied", "Từ chối truy cập")}</p>
              <p className="text-on-error-container leading-relaxed">{effectiveError}</p>
            </div>
          </div>
        )}

        {/* PENDING APPROVAL SCREEN */}
        {pendingApproval ? (
          <div className="mt-6 p-5 sm:p-6 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-left space-y-4 animate-fadeIn">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-600 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px]">hourglass_top</span>
              </div>
              <div>
                <h3 className="text-sm font-bold text-on-surface">
                  {t("auth.pending_title", "Tài khoản đang chờ phê duyệt")}
                </h3>
                <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-700">
                  {t("auth.pending_status_badge", "Chờ Super Admin duyệt")}
                </span>
              </div>
            </div>

            <p className="text-xs text-on-surface-variant leading-relaxed">
              {pendingApproval.message ||
                t(
                  "auth.pending_desc",
                  "Yêu cầu đăng nhập của bạn đã được ghi nhận vào hệ thống. Vui lòng đợi Super Admin phê duyệt và cấp quyền trước khi tiếp tục."
                )}
            </p>

            <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-on-surface-variant">{t("auth.pending_contact_label", "Liên hệ Quản trị viên:")}</span>
                <span className="font-code-sm font-semibold text-primary">
                  {authConfig?.support_email || "superadmin@tgl-sol.com"}
                </span>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  setPendingApproval(null);
                  setErrorMsg(null);
                }}
                className="px-4 py-2 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface text-xs font-semibold transition-colors flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[16px]">arrow_back</span>
                <span>{t("auth.btn_back_login", "Đăng nhập tài khoản khác")}</span>
              </button>
            </div>
          </div>
        ) : loginMode === "google" ? (
          <>
            {/* Organizational Domain Restriction Info Box */}
            <div className="mt-4 p-4 rounded-xl bg-surface-container-low border border-outline-variant/30 text-left">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[20px]">
                    verified_user
                  </span>
                  <span className="font-semibold text-xs sm:text-sm text-on-surface">
                    {t("auth.org_only_title", "Chỉ chấp nhận tài khoản tổ chức")}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-primary-fixed text-on-primary-fixed">
                  {t("auth.security_high", "Bảo mật cao")}
                </span>
              </div>

              <p className="text-xs text-on-surface-variant mt-2 leading-relaxed">
                {t(
                  "auth.org_desc",
                  "Hệ thống chỉ cấp quyền truy cập cho nhân sự đăng nhập bằng tài khoản Google Workspace thuộc các tên miền xác thực:"
                )}
              </p>

              <div className="flex flex-wrap items-center gap-2 mt-3">
                {(authConfig?.allowed_domains && authConfig.allowed_domains.length > 0
                  ? authConfig.allowed_domains
                  : ["tgl-sol.com", "tgl-sol.net"]
                ).map((domain) => (
                  <div
                    key={domain}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-lowest border border-outline-variant/30 text-primary text-xs font-semibold shadow-2xs"
                  >
                    <span className="material-symbols-outlined text-[15px] text-emerald-600 font-bold">
                      check
                    </span>
                    <span>@{domain}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Google Sign In Button Area */}
            <div className="mt-5">
              <div
                ref={googleBtnContainerRef}
                id="google-signin-btn"
                className="w-full flex justify-center min-h-[44px]"
              />

              {(!authConfig?.google_client_id &&
                !process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) && (
                <button
                  onClick={handleManualLoginClick}
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-xl border border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-high text-on-surface font-medium text-xs sm:text-sm flex items-center justify-center gap-2.5 shadow-xs transition-all disabled:opacity-50"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  <span>
                    {loading
                      ? t("auth.authenticating", "Đang xác thực...")
                      : t("auth.signin_google", "Đăng nhập với Google Workspace")}
                  </span>
                </button>
              )}
            </div>
          </>
        ) : (
          /* LOCAL SUPER ADMIN LOGIN FORM */
          <form onSubmit={handleAdminLoginSubmit} className="space-y-3.5 text-left mt-4 animate-fadeIn">
            <div>
              <label className="text-xs font-semibold text-on-surface block mb-1">
                {t("auth.admin_username_label", "Tên đăng nhập quản trị")}
              </label>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">
                  person
                </span>
                <input
                  required
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="superadmin"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-on-surface block mb-1">
                {t("auth.admin_password_label", "Mật khẩu")}
              </label>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">
                  lock
                </span>
                <input
                  required
                  type={showAdminPassword ? "text" : "password"}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30 text-xs focus:ring-1 focus:ring-primary focus:outline-none font-code-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword(!showAdminPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {showAdminPassword ? "visibility_off" : "visibility"}
                  </span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3 px-4 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-semibold text-xs transition-colors flex items-center justify-center gap-2 shadow-xs disabled:opacity-50"
            >
              {loading ? (
                <>
                  <span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>
                  <span>{t("auth.authenticating", "Đang xác thực...")}</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">login</span>
                  <span>{t("auth.btn_admin_login", "Đăng nhập Quản trị viên")}</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* Card Security Footer */}
        <div className="mt-8 pt-4 border-t border-surface-container-high/60 flex flex-wrap items-center justify-center gap-2 text-xs">
          <span className="material-symbols-outlined text-primary text-[16px]">
            lock
          </span>
          <span className="font-medium text-primary">
            {t("auth.internal_security", "Bảo mật dữ liệu nội bộ TGL Solutions")}
          </span>
          <span className="text-outline-variant">•</span>
          <span className="text-on-surface-variant">{t("auth.zero_cross_leak", "Zero Cross-Project Leakage")}</span>
        </div>
      </div>

      {/* Page Bottom Footer */}
      <footer className="w-full max-w-4xl mx-auto py-4 px-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-on-surface-variant relative z-10">
        <span>{t("auth.footer_copy", "© 2026 TGL Solutions. Enterprise Knowledge Platform.")}</span>
        <span className="hidden sm:inline text-outline-variant">|</span>
        <span>{t("auth.footer_iso", "Tiêu chuẩn ISO/IEC 27001")}</span>
        <span className="text-outline-variant">•</span>
        <span>{t("auth.footer_policy", "Chính sách AI & RAG")}</span>
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-xs text-on-surface-variant">
          Loading...
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
