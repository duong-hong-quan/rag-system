"use client";

import { Select } from "antd";
import { useTranslation } from "react-i18next";
import { useAppDispatch } from "@/modules/shared/store/store";
import { setCreateProjectModalOpen } from "@/modules/shared/store/uiSlice";
import type { Project } from "@/modules/shared/types/api";

interface ProjectSelectorProps {
  projects: Project[];
  selectedProjectId: string | null;
  onSelect: (projectId: string) => void;
  onProjectCreated: (project: Project) => void;
}

export function ProjectSelector({
  projects,
  selectedProjectId,
  onSelect,
}: ProjectSelectorProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();

  const options = projects.map((p) => ({
    label: (
      <div className="flex items-center gap-2">
        <span className="material-symbols-outlined text-[16px] text-primary">folder</span>
        <span className="font-medium text-on-surface">{p.name}</span>
      </div>
    ),
    value: p.id,
  }));

  return (
    <div className="flex items-center gap-3">
      <Select
        value={selectedProjectId}
        onChange={onSelect}
        placeholder={t("project.select_placeholder")}
        options={options}
        size="large"
        className="flex-1"
      />
      <button
        type="button"
        onClick={() => dispatch(setCreateProjectModalOpen(true))}
        className="h-10 px-4 rounded-lg bg-primary hover:bg-primary-container text-on-primary text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors shadow-xs"
      >
        <span className="material-symbols-outlined text-[18px]">add</span>
        <span>{t("project.create_button")}</span>
      </button>
    </div>
  );
}
