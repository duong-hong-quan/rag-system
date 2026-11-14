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
import { apiFetch } from "@/modules/shared/api/client";

type StepStatus = "pending" | "running" | "done" | "error";

interface StepItem {
  id: "health" | "auth" | "projects";
  status: StepStatus;
  detailKey?: string;
  detailParams?: Record<string, unknown>;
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
    detailParams?: Record<string, unknown>,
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

    // Step 1: Verify Backend Health Endpoint
    updateStep("health", "running", "loading.step_health_desc_running");
    let healthPassed = false;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7000);

      const res = await apiFetch("/health", {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(t("loading.step_health_http_error", { status: res.status }));
      }
      healthPassed = true;
      updateStep("health", "done", "loading.step_health_desc_done");
      setProgress(45);
    } catch (err: unknown) {
      const errObj = err as { name?: string; message?: string };
      const errDetail =
        errObj?.name === "AbortError"
          ? t("loading.step_health_timeout")
          : errObj?.message || t("loading.step_health_failed");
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

    // Step 2: Initialize Auth & Verify Session
    updateStep("auth", "running", "loading.step_auth_desc_running");
    dispatch(initializeAuth());

    try {
      const currentUser = await fetchCurrentUser();
      dispatch(setCredentials({ user: currentUser }));
      updateStep("auth", "done", "loading.step_auth_desc_done");
      setProgress(75);
    } catch {
      updateStep("auth", "running", "loading.step_auth_redirecting");
      setProgress(80);
      const target =
        typeof window !== "undefined" ? `${pathname}${window.location.search}` : pathname;
      router.replace(`/login?redirect=${encodeURIComponent(target)}`);
      runningRef.current = false;
      return;
    }

    // Step 3: Preload Accessible Projects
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
    } catch (pErr) {
      console.warn("Could not preload projects during startup:", pErr);
      dispatch(setProjectLoading(false));
      updateStep("projects", "done", "loading.step_projects_desc_warning");
      setProgress(95);
    }

    // Step 4: Ensure Material Symbols Web Font Ready
    if (typeof document !== "undefined" && document.fonts) {
      try {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 1000)),
        ]);
      } catch {
        // Ignore font readiness timeout
      }
    }

    setProgress(100);
    setIsFinishing(true);
    await new Promise((r) => setTimeout(r, 120));
    dispatch(setAppReady(true));
    runningRef.current = false;
  }, [dispatch, pathname, router, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void runStartupSequence();
    }, 0);
    return () => clearTimeout(timer);
  }, [runStartupSequence]);

  return (
    <div
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-surface-container text-on-surface transition-opacity duration-200 font-sans overflow-hidden ${
        isFinishing ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
    >
      <div className="relative z-10 w-full max-w-[460px] mx-4 p-6 sm:p-8 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-md flex flex-col items-center text-center">
        <div className="relative mb-5">
          <div className="w-14 h-14 rounded-2xl bg-surface-container-low border border-outline-variant/30 shadow-sm flex items-center justify-center p-2.5">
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

        <div className="flex items-center gap-2 mb-1">
          <h1 className="text-xl font-bold tracking-tight text-on-surface font-headline-sm">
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

        <div className="w-full mb-6">
          <div className="flex items-center justify-between text-xs font-medium text-on-surface-variant mb-2">
            <span>{t("loading.progress_label")}</span>
            <span className="text-primary font-bold font-code-sm">{progress}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-surface-container-high overflow-hidden border border-outline-variant/30">
            <div
              className="h-full bg-primary transition-all duration-300 ease-out rounded-full"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        <div className="w-full space-y-2.5 text-left mb-6">
          {steps.map((step) => (
            <div
              key={step.id}
              className="flex items-start gap-3 p-3 rounded-xl bg-surface-container-low border border-outline-variant/30 transition-all duration-200"
            >
              <div className="mt-0.5 shrink-0">
                {step.status === "done" && (
                  <div className="w-5 h-5 rounded-full bg-secondary-container/40 text-secondary border border-secondary/30 flex items-center justify-center">
                    <span className="material-symbols-outlined text-[14px]">check</span>
                  </div>
                )}
                {step.status === "running" && (
                  <div className="w-5 h-5 rounded-full bg-primary/10 text-primary border border-primary/30 flex items-center justify-center">
                    <span className="material-symbols-outlined text-[14px] animate-spin">
                      progress_activity
                    </span>
                  </div>
                )}
                {step.status === "error" && (
                  <div className="w-5 h-5 rounded-full bg-error-container text-error border border-error/30 flex items-center justify-center">
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </div>
                )}
                {step.status === "pending" && (
                  <div className="w-5 h-5 rounded-full bg-surface-container-high border border-outline-variant/40 flex items-center justify-center">
                    <div className="w-1.5 h-1.5 rounded-full bg-outline-variant" />
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-on-surface truncate">
                  {getStepTitle(step.id)}
                </div>
                <div className="text-[11px] text-on-surface-variant leading-tight truncate mt-0.5">
                  {getStepDescription(step)}
                </div>
                {step.error && (
                  <div className="mt-1.5 text-[11px] text-on-error-container bg-error-container/60 p-2 rounded-lg border border-error/30 leading-normal">
                    {step.error}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {fatalError && (
          <div className="w-full">
            <button
              type="button"
              onClick={() => {
                runningRef.current = false;
                void runStartupSequence();
              }}
              className="w-full py-2.5 px-4 rounded-lg bg-primary hover:bg-primary/90 text-on-primary font-medium text-xs shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">refresh</span>
              <span>{t("loading.retry_btn")}</span>
            </button>
          </div>
        )}

        <div className="mt-5 text-[11px] text-on-surface-variant flex items-center justify-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-secondary animate-ping" />
          <span>{t("loading.footer_note")}</span>
        </div>
      </div>
    </div>
  );
}
