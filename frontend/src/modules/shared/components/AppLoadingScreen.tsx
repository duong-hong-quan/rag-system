"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { initializeAuth } from "@/modules/auth/store/authSlice";
import { setProjects, setProjectLoading, setProjectError } from "@/modules/projects/store/projectSlice";
import { setAppReady } from "@/modules/shared/store/uiSlice";
import { listProjects } from "@/modules/projects/api/projectApi";
import { API_BASE_URL } from "@/modules/shared/api/config";

type StepStatus = "pending" | "running" | "done" | "error";

interface StepItem {
  id: "health" | "auth" | "projects";
  title: string;
  description: string;
  status: StepStatus;
  error?: string;
}

export function AppLoadingScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const dispatch = useAppDispatch();
  const auth = useAppSelector((state) => state.auth);

  const [steps, setSteps] = useState<StepItem[]>([
    {
      id: "health",
      title: "Kết nối hệ thống AI Core & Dữ liệu",
      description: "Đang kiểm tra tình trạng dịch vụ Backend và Database...",
      status: "running",
    },
    {
      id: "auth",
      title: "Xác thực phiên làm việc & Phân quyền",
      description: "Chờ kiểm tra kết nối hệ thống...",
      status: "pending",
    },
    {
      id: "projects",
      title: "Không gian làm việc & Dự án tri thức",
      description: "Chờ xác thực tài khoản...",
      status: "pending",
    },
  ]);

  const [progress, setProgress] = useState<number>(15);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [isFinishing, setIsFinishing] = useState<boolean>(false);
  const runningRef = useRef(false);

  const updateStep = (
    id: "health" | "auth" | "projects",
    status: StepStatus,
    description?: string,
    error?: string
  ) => {
    setSteps((prev) =>
      prev.map((step) =>
        step.id === id
          ? {
              ...step,
              status,
              ...(description ? { description } : {}),
              ...(error !== undefined ? { error } : {}),
            }
          : step
      )
    );
  };

  const runStartupSequence = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setFatalError(null);
    setProgress(15);

    // =========================================================================
    // Bước 1: Kiểm tra kết nối Backend & Health Endpoint
    // =========================================================================
    updateStep("health", "running", "Đang gửi yêu cầu kiểm tra tới máy chủ Backend...");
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
        throw new Error(`Máy chủ phản hồi mã lỗi HTTP ${res.status}`);
      }
      healthPassed = true;
      updateStep("health", "done", "Kết nối máy chủ Backend & Cơ sở dữ liệu sẵn sàng.");
      setProgress(40);
    } catch (err: any) {
      const errDetail =
        err.name === "AbortError"
          ? "Hết thời gian chờ kết nối (Timeout 7s)."
          : err.message || "Không thể kết nối tới máy chủ.";
      updateStep("health", "error", "Không thể kết nối đến máy chủ Backend.", errDetail);
      setFatalError(`Lỗi kết nối Backend: ${errDetail}. Vui lòng kiểm tra Docker hoặc mạng.`);
      runningRef.current = false;
      return;
    }

    if (!healthPassed) {
      runningRef.current = false;
      return;
    }

    // =========================================================================
    // Bước 2: Khởi tạo Auth & Kiểm tra phiên đăng nhập
    // =========================================================================
    updateStep("auth", "running", "Đang kiểm tra token xác thực và quyền truy cập...");
    dispatch(initializeAuth());

    // Đợi 1 nhịp ngắn để state hoặc storage đồng bộ
    await new Promise((r) => setTimeout(r, 200));

    const token =
      typeof window !== "undefined" ? localStorage.getItem("tgl_rag_token") : null;

    if (!token) {
      updateStep("auth", "running", "Chưa đăng nhập. Đang chuyển hướng đến cổng xác thực Google...");
      setProgress(75);
      await new Promise((r) => setTimeout(r, 400));
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
      runningRef.current = false;
      return;
    }

    updateStep("auth", "done", "Xác thực phiên làm việc thành công.");
    setProgress(70);

    // =========================================================================
    // Bước 3: Nạp danh mục dự án & không gian làm việc
    // =========================================================================
    updateStep("projects", "running", "Đang nạp danh sách dự án tri thức...");
    dispatch(setProjectLoading(true));
    try {
      const projectList = await listProjects();
      dispatch(setProjects(projectList));
      dispatch(setProjectLoading(false));

      const count = projectList.length;
      updateStep(
        "projects",
        "done",
        count > 0
          ? `Đã tải ${count} dự án. Không gian làm việc sẵn sàng.`
          : "Chưa có dự án nào. Sẵn sàng tạo không gian làm việc mới."
      );
      setProgress(100);
    } catch (pErr: any) {
      console.warn("Could not preload projects during startup:", pErr);
      // Không chặn đứng hoàn toàn nếu chỉ là lỗi nạp dự án, cho phép vào app để retry
      updateStep(
        "projects",
        "done",
        "Không thể tải trước danh mục dự án (sẽ tự động tải lại trong giao diện)."
      );
      setProgress(100);
    }

    // =========================================================================
    // Bước 4: Hoàn tất & Mở giao diện ứng dụng
    // =========================================================================
    setIsFinishing(true);
    await new Promise((r) => setTimeout(r, 350));
    dispatch(setAppReady(true));
    runningRef.current = false;
  }, [dispatch, pathname, router]);

  useEffect(() => {
    runStartupSequence();
  }, [runStartupSequence]);

  return (
    <div
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-slate-950 text-slate-100 transition-opacity duration-500 font-sans ${
        isFinishing ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
    >
      {/* Dynamic Background Glowing Mesh */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-32 -left-32 w-96 h-96 bg-blue-600/20 rounded-full blur-[120px]" />
        <div className="absolute top-1/2 -right-32 w-96 h-96 bg-indigo-600/15 rounded-full blur-[140px]" />
        <div className="absolute -bottom-32 left-1/3 w-96 h-96 bg-emerald-600/15 rounded-full blur-[120px]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#1e293b15_1px,transparent_1px),linear-gradient(to_bottom,#1e293b15_1px,transparent_1px)] bg-[size:40px_40px] opacity-40" />
      </div>

      {/* Main Glass Card */}
      <div className="relative z-10 w-full max-w-md mx-4 p-8 rounded-2xl bg-slate-900/80 backdrop-blur-xl border border-slate-800 shadow-2xl shadow-blue-950/40 flex flex-col items-center text-center">
        {/* Animated Brand Logo Icon */}
        <div className="relative mb-6">
          <div className="absolute -inset-2 bg-gradient-to-r from-blue-600 to-indigo-500 rounded-2xl blur-lg opacity-60 animate-pulse" />
          <div className="relative w-16 h-16 rounded-2xl bg-slate-900 border border-slate-700/80 flex items-center justify-center p-3 shadow-inner">
            <img src="/logo-icon.svg" alt="TGL Solutions" className="w-full h-full object-contain" />
          </div>
        </div>

        {/* Brand Titles */}
        <div className="flex items-center gap-2 mb-1">
          <h1 className="text-xl font-bold tracking-tight text-white">
            TGL SOLUTIONS <span className="text-blue-400">RAG PRO</span>
          </h1>
          <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-blue-500/10 text-blue-400 border border-blue-500/30 rounded-full">
            Enterprise
          </span>
        </div>
        <p className="text-xs text-slate-400 mb-6">
          Đang chuẩn bị không gian làm việc & kiểm tra hạ tầng bảo mật...
        </p>

        {/* Progress Bar Container */}
        <div className="w-full mb-6">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400 mb-2">
            <span>Tiến trình khởi tạo</span>
            <span className="text-blue-400 font-semibold">{progress}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden border border-slate-700/50">
            <div
              className="h-full bg-gradient-to-r from-blue-600 via-indigo-500 to-emerald-400 transition-all duration-500 ease-out rounded-full shadow-sm"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Step Checklist */}
        <div className="w-full space-y-3 text-left mb-6">
          {steps.map((step) => {
            return (
              <div
                key={step.id}
                className="flex items-start gap-3 p-2.5 rounded-lg bg-slate-950/50 border border-slate-800/80 transition-all duration-300"
              >
                {/* Status Indicator Icon */}
                <div className="mt-0.5 flex-shrink-0">
                  {step.status === "done" && (
                    <div className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 flex items-center justify-center">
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
                    <div className="w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/40 flex items-center justify-center">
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
                    <div className="w-5 h-5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/40 flex items-center justify-center">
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
                    <div className="w-5 h-5 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-500">
                      <div className="w-1.5 h-1.5 rounded-full bg-slate-600" />
                    </div>
                  )}
                </div>

                {/* Text Content */}
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-slate-200 truncate">
                    {step.title}
                  </div>
                  <div className="text-[11px] text-slate-400 leading-tight truncate">
                    {step.description}
                  </div>
                  {step.error && (
                    <div className="mt-1 text-[10px] text-rose-400 bg-rose-950/40 p-1.5 rounded border border-rose-800/40">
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
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-medium text-xs shadow-lg shadow-blue-600/30 transition-all flex items-center justify-center gap-2"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              <span>Thử kết nối lại hệ thống</span>
            </button>
          </div>
        )}

        {/* Footer Subtext */}
        <div className="mt-4 text-[10px] text-slate-500 flex items-center justify-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
          <span>Hạ tầng bảo mật TGL Solutions • Phiên bản 2026</span>
        </div>
      </div>
    </div>
  );
}
