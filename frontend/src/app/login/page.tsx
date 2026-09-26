"use client";

import { useEffect, useState, Suspense, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { useTranslation } from "react-i18next";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { setCredentials } from "@/modules/auth/store/authSlice";
import { getAuthConfig, loginWithGoogle } from "@/modules/auth/api/authApi";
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
  const { isAuthenticated } = useAppSelector((state) => state.auth);

  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const googleBtnContainerRef = useRef<HTMLDivElement>(null);

  const redirectUrl = searchParams.get("redirect") || "/";

  // Redirect if already authenticated
  useEffect(() => {
    if (isAuthenticated) {
      router.replace(redirectUrl);
    }
  }, [isAuthenticated, redirectUrl, router]);

  // Handle Google OAuth Credential Response
  const handleCredentialResponse = useCallback(
    async (response: any) => {
      if (!response?.credential) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await loginWithGoogle(response.credential);
        dispatch(
          setCredentials({
            user: res.user,
            token: res.access_token,
          })
        );
        router.replace(redirectUrl);
      } catch (err: any) {
        setErrorMsg(
          err.message ||
            t(
              "auth.default_error",
              "Xác thực Google thất bại. Vui lòng đăng nhập bằng tài khoản @tgl-sol.com hoặc @tgl-sol.net."
            )
        );
      } finally {
        setLoading(false);
      }
    },
    [dispatch, redirectUrl, router, t]
  );

  // Fetch auth config and initialize Google Identity Services
  useEffect(() => {
    const initGoogleAuthWithId = (clientId: string) => {
      if (typeof window === "undefined" || !clientId) return;

      const runInit = () => {
        if (window.google?.accounts?.id) {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: handleCredentialResponse,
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
        const existingScript = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
        if (!existingScript) {
          const script = document.createElement("script");
          script.src = "https://accounts.google.com/gsi/client";
          script.async = true;
          script.defer = true;
          script.onload = runInit;
          document.body.appendChild(script);
        }
      }
    };

    getAuthConfig()
      .then((cfg) => {
        setAuthConfig(cfg);
        const clientId =
          cfg.google_client_id ||
          process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
          "";
        if (clientId) {
          initGoogleAuthWithId(clientId);
        }
      })
      .catch((err) => {
        console.warn("Failed to load auth config from backend, trying env fallback:", err);
        const fallbackClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";
        if (fallbackClientId) {
          initGoogleAuthWithId(fallbackClientId);
        }
      });
  }, [handleCredentialResponse, i18n.language]);

  const handleManualLoginClick = () => {
    if (window.google?.accounts?.id) {
      window.google.accounts.id.prompt();
    }
  };

  return (
    <div
      className="min-h-screen w-full flex flex-col justify-between items-center py-8 sm:py-12 px-4 relative overflow-hidden font-sans"
      style={{
        backgroundColor: "#F8FAFC",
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
      <div className="my-auto w-full max-w-[540px] bg-white rounded-[24px] border border-[#E2E8F0] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.06),0_1px_3px_rgba(0,0,0,0.02)] p-8 sm:p-11 text-center relative z-10">
        {/* Top Logo Container matching current codebase icon */}
        <div className="mx-auto flex flex-col items-center justify-center mb-5">
          <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200/90 shadow-sm flex items-center justify-center p-2.5">
            <Image
              src="/logo-icon.svg"
              alt="TGL Solutions"
              width={40}
              height={40}
              className="w-full h-full object-contain"
            />
          </div>
        </div>

        {/* Brand Title and Subtitle */}
        <h1 className="text-2xl sm:text-[26px] font-bold text-[#0F172A] tracking-tight">
          {t("app.title", "TGL Solutions RAG Pro")}
        </h1>
        <p className="text-xs sm:text-sm text-[#64748B] mt-2 max-w-sm mx-auto leading-relaxed">
          {t("auth.portal_subtitle", "Cổng Xác thực Google Workspace Doanh nghiệp & Kho Tri thức Bảo mật")}
        </p>

        {/* Organizational Domain Restriction Info Box */}
        <div className="mt-7 p-5 rounded-2xl bg-[#F0F7FF] border border-[#BFDBFE]/80 text-left">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[#2563EB] text-[20px]">
                verified_user
              </span>
              <span className="font-semibold text-xs sm:text-sm text-[#1E3A8A]">
                {t("auth.org_only_title", "Chỉ chấp nhận tài khoản tổ chức")}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[#DBEAFE] text-[#1D4ED8]">
              {t("auth.security_high", "Bảo mật cao")}
            </span>
          </div>

          <p className="text-xs text-[#475569] mt-2.5 leading-relaxed">
            {t(
              "auth.org_desc",
              "Hệ thống chỉ cấp quyền truy cập cho nhân sự đăng nhập bằng tài khoản Google Workspace thuộc 2 tên miền xác thực:"
            )}
          </p>

          <div className="flex flex-wrap items-center gap-2 mt-3.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#CBD5E1] text-[#2563EB] text-xs font-semibold shadow-2xs">
              <span className="material-symbols-outlined text-[15px] text-[#10B981] font-bold">
                check
              </span>
              <span>@tgl-sol.com</span>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#CBD5E1] text-[#2563EB] text-xs font-semibold shadow-2xs">
              <span className="material-symbols-outlined text-[15px] text-[#10B981] font-bold">
                check
              </span>
              <span>@tgl-sol.net</span>
            </div>
          </div>
        </div>

        {/* Error Alert Box */}
        {errorMsg && (
          <div className="mt-4 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] flex items-start gap-2.5 text-left text-xs animate-fadeIn">
            <span className="material-symbols-outlined text-[18px] shrink-0 text-[#DC2626] mt-0.5">
              error
            </span>
            <div className="space-y-0.5">
              <p className="font-semibold text-[#991B1B]">{t("auth.access_denied", "Từ chối truy cập")}</p>
              <p className="text-[#B91C1C] leading-relaxed">{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Sign In Button Area */}
        <div className="mt-6">
          {/* Official Google Identity Services Container */}
          <div
            ref={googleBtnContainerRef}
            id="google-signin-btn"
            className="w-full flex justify-center min-h-[44px]"
          />

          {/* Styled Fallback / Direct Trigger Button */}
          {(!authConfig?.google_client_id &&
            !process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) && (
            <button
              onClick={handleManualLoginClick}
              disabled={loading}
              className="w-full py-3.5 px-6 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#1E293B] font-medium text-sm flex items-center justify-center gap-3 shadow-xs hover:border-[#CBD5E1] transition-all cursor-pointer active:scale-[0.99] disabled:opacity-50"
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

        {/* Card Security Footer */}
        <div className="mt-8 pt-5 border-t border-[#F1F5F9] flex flex-wrap items-center justify-center gap-2 text-xs">
          <span className="material-symbols-outlined text-[#2563EB] text-[16px]">
            lock
          </span>
          <span className="font-medium text-[#2563EB]">
            {t("auth.internal_security", "Bảo mật dữ liệu nội bộ TGL Solutions")}
          </span>
          <span className="text-[#94A3B8]">•</span>
          <span className="text-[#94A3B8]">{t("auth.zero_cross_leak", "Zero Cross-Project Leakage")}</span>
        </div>
      </div>

      {/* Page Bottom Footer matching screenshot */}
      <footer className="w-full max-w-4xl mx-auto py-4 px-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-[#64748B] relative z-10">
        <span>{t("auth.footer_copy", "© 2026 TGL Solutions. Enterprise Knowledge Platform.")}</span>
        <span className="hidden sm:inline text-slate-300">|</span>
        <span>{t("auth.footer_iso", "Tiêu chuẩn ISO/IEC 27001")}</span>
        <span className="text-slate-400">•</span>
        <span>{t("auth.footer_policy", "Chính sách AI & RAG")}</span>
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-xs text-slate-500">
          Loading...
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
