"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { ProjectModal } from "@/modules/projects/components/ProjectModal";
import { AppLoadingScreen } from "./AppLoadingScreen";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { initializeAuth } from "@/modules/auth/store/authSlice";
import { PermissionProvider } from "@/modules/shared/auth/PermissionContext";

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const dispatch = useAppDispatch();
  const { isAppReady } = useAppSelector((state) => state.ui);
  const { isAuthenticated, isInitialized } = useAppSelector((state) => state.auth);

  useEffect(() => {
    if (!isInitialized) {
      dispatch(initializeAuth());
    }
  }, [dispatch, isInitialized]);

  useEffect(() => {
    if (isAppReady && isInitialized && !isAuthenticated && pathname !== "/login") {
      const target =
        typeof window !== "undefined" ? `${pathname}${window.location.search}` : pathname;
      router.replace(`/login?redirect=${encodeURIComponent(target)}`);
    }
  }, [isAppReady, isInitialized, isAuthenticated, pathname, router]);

  // Block rendering and show loading screen until all systems, auth, and projects are OK
  if (!isAppReady) {
    return <AppLoadingScreen />;
  }

  return (
    <PermissionProvider>
      <div className="min-h-screen bg-surface-container text-on-surface font-sans">
        <Sidebar />
        <TopBar />
        <ProjectModal />
        <div className="pl-0 lg:pl-60 transition-all duration-300">
          <main className="relative pt-16 min-h-screen bg-surface-container overflow-x-hidden">
            {children}
          </main>
        </div>
      </div>
    </PermissionProvider>
  );
}
