"use client";

import { useState, useMemo } from "react";
import { Popover } from "antd";
import { useTranslation } from "react-i18next";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { useCan } from "@/modules/shared/auth/PermissionContext";
import { useAppDispatch } from "@/modules/shared/store/store";
import { setCreateProjectModalOpen } from "@/modules/shared/store/uiSlice";

interface ProjectDropdownProps {
  mounted?: boolean;
}

export function ProjectDropdown({ mounted = true }: ProjectDropdownProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { projects, activeProjectId, activeProject, switchProject } = useProjects();
  const { can, isGlobalAdmin } = useCan();
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  const canCreateProject =
    isGlobalAdmin ||
    projects.length === 0 ||
    can(["project:update", "project:delete"], "any");

  const filteredProjects = useMemo(() => {
    if (!searchTerm.trim()) return projects;
    const term = searchTerm.toLowerCase().trim();
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        (p.description && p.description.toLowerCase().includes(term))
    );
  }, [projects, searchTerm]);

  const handleSelect = (id: string) => {
    switchProject(id);
    setOpen(false);
    setSearchTerm("");
  };

  const handleCreateNew = () => {
    setOpen(false);
    setSearchTerm("");
    dispatch(setCreateProjectModalOpen(true));
  };

  const dropdownContent = (
    <div className="w-[300px] sm:w-[350px] py-1 text-on-surface bg-surface-container-lowest">
      {/* Search Bar */}
      <div className="px-3 pb-2.5 pt-1 border-b border-outline-variant/20">
        <div className="relative flex items-center">
          <span className="material-symbols-outlined absolute left-2.5 text-outline text-[18px]">
            search
          </span>
          <input
            type="text"
            className="w-full pl-9 pr-8 py-1.5 text-xs bg-surface-container-low rounded-lg border border-outline-variant/30 focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-all text-on-surface placeholder:text-outline"
            placeholder={t("topbar.search_projects_placeholder", "Tìm kiếm dự án RAG...")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            autoFocus
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              className="absolute right-2 text-outline hover:text-on-surface text-[14px]"
              title={t("common.clear_search", "Xóa tìm kiếm")}
              aria-label={t("common.clear_search", "Xóa tìm kiếm")}
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          )}
        </div>
      </div>

      {/* Projects List */}
      <div className="max-h-[280px] overflow-y-auto px-1.5 py-1.5 space-y-1">
        {filteredProjects.length > 0 ? (
          filteredProjects.map((p) => {
            const isSelected = p.id === activeProjectId;
            return (
              <div
                key={p.id}
                onClick={() => handleSelect(p.id)}
                className={`group flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg cursor-pointer transition-all ${
                  isSelected
                    ? "bg-primary/10 text-primary font-medium"
                    : "hover:bg-surface-container-high text-on-surface"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`material-symbols-outlined text-[20px] shrink-0 ${
                      isSelected ? "text-primary" : "text-outline group-hover:text-primary"
                    }`}
                  >
                    folder
                  </span>
                  <div className="flex flex-col min-w-0 text-left">
                    <span
                      className={`text-xs sm:text-[13px] font-semibold truncate leading-tight ${
                        isSelected ? "text-primary" : "text-on-surface"
                      }`}
                    >
                      {p.name}
                    </span>
                    {p.description && (
                      <span className="text-[11px] text-on-surface-variant truncate max-w-[220px] mt-0.5 font-normal">
                        {p.description}
                      </span>
                    )}
                    <span className="text-[10px] text-outline font-code-sm mt-0.5">
                      ID: {p.id.slice(0, 8)}
                    </span>
                  </div>
                </div>

                {isSelected ? (
                  <span className="material-symbols-outlined text-primary text-[18px] shrink-0">
                    check_circle
                  </span>
                ) : (
                  <span className="material-symbols-outlined text-transparent group-hover:text-on-surface-variant text-[16px] shrink-0">
                    arrow_forward
                  </span>
                )}
              </div>
            );
          })
        ) : (
          <div className="py-6 text-center text-on-surface-variant flex flex-col items-center">
            <span className="material-symbols-outlined text-outline text-[32px] mb-1">
              search_off
            </span>
            <span className="text-xs">
              {t("topbar.no_projects_found", "Không tìm thấy dự án phù hợp")}
            </span>
          </div>
        )}
      </div>

      {/* Footer: Create Project Button */}
      {canCreateProject && (
        <div className="px-2 pt-2 border-t border-outline-variant/20 mt-1">
          <button
            type="button"
            data-testid="create-project-button"
            onClick={handleCreateNew}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-primary hover:bg-primary/10 font-semibold text-xs transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">add_circle</span>
            <span>{t("topbar.create_project", "+ Tạo dự án RAG mới")}</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <Popover
      content={dropdownContent}
      trigger="click"
      open={open}
      onOpenChange={setOpen}
      placement="bottomLeft"
      classNames={{ root: "project-dropdown-popover" }}
      styles={{ container: { padding: "6px 4px", borderRadius: 12 } }}
    >
      <button
        type="button"
        data-testid="project-dropdown-trigger"
        className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container-high cursor-pointer transition-colors border border-outline-variant/30 max-w-[190px] sm:max-w-[260px] md:max-w-[320px] shrink-0"
      >
        <span className="material-symbols-outlined text-primary text-[18px] shrink-0">
          source_environment
        </span>
        <div className="flex flex-col text-left min-w-0">
          <span
            className="font-label-sm text-xs sm:text-[13px] text-on-surface font-semibold truncate max-w-[115px] sm:max-w-[180px] md:max-w-[235px]"
            suppressHydrationWarning
          >
            {activeProject
              ? `${t("topbar.project_prefix", "Dự án:")} ${activeProject.name}`
              : t("topbar.select_project", "Chọn dự án RAG")}
          </span>
          <span
            className="font-code-sm text-[10px] text-on-surface-variant font-medium truncate"
            suppressHydrationWarning
          >
            {activeProject
              ? `ID: ${activeProjectId?.slice(0, 8)}`
              : mounted
              ? t("topbar.ready", "Sẵn sàng")
              : ""}
          </span>
        </div>
        <span className="material-symbols-outlined text-on-surface-variant text-[16px] shrink-0">
          {open ? "expand_less" : "expand_more"}
        </span>
      </button>
    </Popover>
  );
}
