"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { ProjectModal } from "@/modules/projects/components/ProjectModal";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { initializeAuth } from "@/modules/auth/store/authSlice";

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const dispatch = useAppDispatch();
  const { isAuthenticated, isInitialized } = useAppSelector((state) => state.auth);

  useEffect(() => {
    dispatch(initializeAuth());
  }, [dispatch]);

  useEffect(() => {
    if (isInitialized && !isAuthenticated && pathname !== "/login") {
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
    }
  }, [isInitialized, isAuthenticated, pathname, router]);

  return (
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
  );
}
