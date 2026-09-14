"use client";

import type { ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { ProjectModal } from "@/modules/projects/components/ProjectModal";

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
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
