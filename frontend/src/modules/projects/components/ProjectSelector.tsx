"use client";

import { Select, Button } from "antd";
import { PlusOutlined, FolderOutlined } from "@ant-design/icons";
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
        <FolderOutlined className="text-blue-600" />
        <span className="font-medium text-gray-900">{p.name}</span>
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
      <Button
        type="primary"
        icon={<PlusOutlined />}
        size="large"
        onClick={() => dispatch(setCreateProjectModalOpen(true))}
        className="bg-blue-600 hover:bg-blue-500 font-medium"
      >
        {t("project.create_button")}
      </Button>
    </div>
  );
}
