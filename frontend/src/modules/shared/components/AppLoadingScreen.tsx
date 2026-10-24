"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Image from "next/image";
import { useRouter, usePathname } from "next/navigation";
import { useTranslation } from "react-i18next";
import { useAppDispatch } from "@/modules/shared/store/store";
import { initializeAuth, setCredentials } from "@/modules/auth/store/authSlice";
import { fetchCurrentUser } from "@/modules/auth/api/authApi";
import { setProjects, setProjectLoading } from "@/modules/projects/store/projectSlice";
import { setAppReady } from "@/modules/shared/store/uiSlice";
import { listProjects } from "@/modules/projects/api/projectApi";
import { API_BASE_URL } from "@/modules/shared/api/config";

type StepStatus = "pending" | "running" | "done" | "error";

interface StepItem {
  id: "health" | "auth" | "projects";
  status: StepStatus;
  detailKey?: string;
  detailParams?: Record<string, any>;
  customDetail?: string;
  error?: string;
}

export function AppLoadingScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const pathname = usePathname();
  const dispatch = useAppDispatch();

  const [steps, setSteps] = useState<StepItem[]>([
    { id: "health", status: "running" },
    { id: "auth", status: "pending" },
    { id: "projects", status: "pending" },
  ]);

  const [progress, setProgress] = useState<number>(15);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [isFinishing, setIsFinishing] = useState<boolean>(false);
  const runningRef = useRef(false);

  const updateStep = (
    id: "health" | "auth" | "projects",
    status: StepStatus,
    detailKey?: string,
    detailParams?: Record<string, any>,
    customDetail?: string,
    error?: string
  ) => {
    setSteps((prev) =>
      prev.map((step) =>
        step.id === id
          ? {
              ...step,
              status,
              ...(detailKey ? { detailKey } : {}),
              ...(detailParams ? { detailParams } : {}),
              ...(customDetail !== undefined ? { customDetail } : {}),
              ...(error !== undefined ? { error } : {}),
            }
          : step
      )
    );
  };

  const getStepTitle = (id: "health" | "auth" | "projects") => {
    return t(`loading.step_${id}_title`);
  };

  const getStepDescription = (step: StepItem) => {
    if (step.customDetail) return step.customDetail;
    if (step.detailKey) return t(step.detailKey, step.detailParams);
    if (step.status === "pending") return t(`loading.step_${step.id}_desc_init`);
    if (step.status === "running") return t(`loading.step_${step.id}_desc_running`);
    if (step.status === "done") return t(`loading.step_${step.id}_desc_done`);
    if (step.status === "error") return t(`loading.step_${step.id}_desc_error`);
    return "";
  };

  const runStartupSequence = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setFatalError(null);
    setProgress(15);

    // =========================================================================
    // Bước 1: Kiểm tra kết nối Backend & Health Endpoint
    // =========================================================================
    updateStep("health", "running", "loading.step_health_desc_running");
    let healthPassed = false;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7000);

      const healthUrl = `${API_BASE_URL}/health`;
      const res = await fetch(healthUrl, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(t("loading.step_health_http_error", { status: res.status }));
      }
      healthPassed = true;
      updateStep("health", "done", "loading.step_health_desc_done");
      setProgress(40);
    } catch (err: any) {
      const errDetail =
        err.name === "AbortError"
          ? t("loading.step_health_timeout")
          : err.message || t("loading.step_health_failed");
      updateStep(
        "health",
        "error",
        "loading.step_health_desc_error",
        undefined,
        undefined,
        errDetail
      );
      setFatalError(t("loading.step_health_fatal", { detail: errDetail }));
      runningRef.current = false;
      return;
    }

    if (!healthPassed) {
      runningRef.current = false;
      return;
    }

    // =========================================================================
    // Bước 2: Khởi tạo Auth & Kiểm tra phiên đăng nhập qua HttpOnly Cookies
    // =========================================================================
    updateStep("auth", "running", "loading.step_auth_desc_running");
    dispatch(initializeAuth());

    try {
      const currentUser = await fetchCurrentUser();
      dispatch(setCredentials({ user: currentUser }));
      updateStep("auth", "done", "loading.step_auth_desc_done");
      setProgress(70);
    } catch {
      updateStep("auth", "running", "loading.step_auth_redirecting");
      setProgress(75);
      await new Promise((r) => setTimeout(r, 350));
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
      runningRef.current = false;
      return;
    }

    // =========================================================================
    // Bước 3: Nạp danh mục dự án & không gian làm việc
    // =========================================================================
    updateStep("projects", "running", "loading.step_projects_desc_running");
    dispatch(setProjectLoading(true));
    try {
      const projectList = await listProjects();
      dispatch(setProjects(projectList));
      dispatch(setProjectLoading(false));

      const count = projectList.length;
      if (count > 0) {
        updateStep("projects", "done", "loading.step_projects_desc_loaded", { count });
      } else {
        updateStep("projects", "done", "loading.step_projects_desc_empty");
      }
      setProgress(95);
    } catch (pErr: any) {
      console.warn("Could not preload projects during startup:", pErr);
      updateStep("projects", "done", "loading.step_projects_desc_warning");
      setProgress(95);
    }

    // =========================================================================
    // Bước 4: Đảm bảo Web Fonts (Material Symbols) đã sẵn sàng trước khi hiển thị
    // Ngăn triệt để lỗi flash text ligature (expand_more, dashboard, etc.)
    // =========================================================================
    if (typeof document !== "undefined" && document.fonts) {
      try {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
      } catch {
        // Fallback gracefully if font ready check fails
      }
    }

    setProgress(100);

    // =========================================================================
    // Bước 5: Hoàn tất & Mở giao diện ứng dụng mượt mà
    // =========================================================================
    setIsFinishing(true);
    await new Promise((r) => setTimeout(r, 300));
    dispatch(setAppReady(true));
    runningRef.current = false;
  }, [dispatch, pathname, router, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      runStartupSequence();
    }, 0);
    return () => clearTimeout(timer);
  }, [runStartupSequence]);

  return (
    <div
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-surface-container text-on-surface transition-opacity duration-300 font-sans overflow-hidden ${
        isFinishing ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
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

      {/* Main Centered Theme Card */}
      <div className="relative z-10 w-full max-w-[460px] mx-4 p-8 sm:p-9 rounded-[24px] bg-surface-container-lowest border border-outline-variant/60 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.06),0_1px_3px_rgba(0,0,0,0.02)] flex flex-col items-center text-center">
        {/* Animated Brand Logo Icon matching login & app style */}
        <div className="relative mb-5">
          <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-center p-2.5">
            <Image
              src="/logo-icon.svg"
              alt="TGL Solutions"
              width={40}
              height={40}
              className="w-full h-full object-contain"
              priority
            />
          </div>
        </div>

        {/* Brand Titles */}
        <div className="flex items-center gap-2 mb-1">
          <h1 className="text-xl font-bold tracking-tight text-on-surface">
            {t("loading.title_prefix")}{" "}
            <span className="text-primary">{t("loading.title_suffix")}</span>
          </h1>
          <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-primary/10 text-primary border border-primary/20 rounded-full">
            {t("loading.badge")}
          </span>
        </div>
        <p className="text-xs text-on-surface-variant mb-6 max-w-xs leading-relaxed">
          {t("loading.subtitle")}
        </p>

        {/* Progress Bar Container */}
        <div className="w-full mb-6">
          <div className="flex items-center justify-between text-xs font-medium text-on-surface-variant mb-2">
            <span>{t("loading.progress_label")}</span>
            <span className="text-primary font-bold font-mono">{progress}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-surface-container-high overflow-hidden border border-outline-variant/30">
            <div
              className="h-full bg-gradient-to-r from-primary via-primary-container to-emerald-500 transition-all duration-500 ease-out rounded-full shadow-2xs"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Step Checklist */}
        <div className="w-full space-y-2.5 text-left mb-6">
          {steps.map((step) => {
            return (
              <div
                key={step.id}
                className="flex items-start gap-3 p-3 rounded-xl bg-surface-container-low border border-outline-variant/40 transition-all duration-200"
              >
                {/* Status Indicator Icon */}
                <div className="mt-0.5 shrink-0">
                  {step.status === "done" && (
                    <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 border border-emerald-300 flex items-center justify-center shadow-2xs">
                      <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor">
                        <path
                          fillRule="evenodd"
                          d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                          clipRule="evenodd"
                        />
                      </svg>
                    </div>
                  )}
                  {step.status === "running" && (
                    <div className="w-5 h-5 rounded-full bg-primary/10 text-primary border border-primary/30 flex items-center justify-center shadow-2xs">
                      <svg className="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8v8H4z"
                        />
                      </svg>
                    </div>
                  )}
                  {step.status === "error" && (
                    <div className="w-5 h-5 rounded-full bg-rose-100 text-rose-600 border border-rose-300 flex items-center justify-center shadow-2xs">
                      <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor">
                        <path
                          fillRule="evenodd"
                          d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                          clipRule="evenodd"
                        />
                      </svg>
                    </div>
                  )}
                  {step.status === "pending" && (
                    <div className="w-5 h-5 rounded-full bg-surface-container-high border border-outline-variant/60 flex items-center justify-center">
                      <div className="w-1.5 h-1.5 rounded-full bg-outline-variant" />
                    </div>
                  )}
                </div>

                {/* Text Content */}
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-on-surface truncate">
                    {getStepTitle(step.id)}
                  </div>
                  <div className="text-[11px] text-on-surface-variant leading-tight truncate mt-0.5">
                    {getStepDescription(step)}
                  </div>
                  {step.error && (
                    <div className="mt-1.5 text-[10.5px] text-rose-700 bg-rose-50 p-2 rounded-lg border border-rose-200 leading-normal">
                      {step.error}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Fatal Error & Retry Button */}
        {fatalError && (
          <div className="w-full">
            <button
              onClick={() => {
                runningRef.current = false;
                runStartupSequence();
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary/90 text-white font-medium text-xs shadow-md shadow-primary/20 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              <span>{t("loading.retry_btn")}</span>
            </button>
          </div>
        )}

        {/* Footer Subtext */}
        <div className="mt-5 text-[11px] text-on-surface-variant flex items-center justify-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
          <span>{t("loading.footer_note")}</span>
        </div>
      </div>
    </div>
  );
}
