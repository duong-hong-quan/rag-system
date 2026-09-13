"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Layout, Select, Button, Space, Avatar, Dropdown } from "antd";
import {
  FolderOutlined,
  PlusOutlined,
  GlobalOutlined,
  UserOutlined,
  FileTextOutlined,
  MessageOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useProjects } from "@/hooks/useProjects";
import { useAppDispatch, useAppSelector } from "@/store/store";
import { setCreateProjectModalOpen, setLanguage } from "@/store/uiSlice";

const { Header } = Layout;

export function TopBar() {
  const pathname = usePathname();
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { projects, activeProjectId, switchProject, loading } = useProjects();
  const currentLang = useAppSelector((state) => state.ui.language);

  const toggleLanguage = (lang: "vi" | "en") => {
    dispatch(setLanguage(lang));
    i18n.changeLanguage(lang);
  };

  const projectOptions = projects.map((p) => ({
    label: (
      <div className="flex items-center gap-2">
        <FolderOutlined className="text-accent" />
        <span className="font-medium">{p.name}</span>
      </div>
    ),
    value: p.id,
  }));

  return (
    <Header className="flex items-center justify-between px-6 bg-white border-b border-gray-200 h-16 shadow-xs z-10">
      <div className="flex items-center gap-8">
        {/* Logo & App Title */}
        <Link href="/" className="flex items-center gap-2.5 text-gray-900 font-bold text-base hover:opacity-90">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white font-bold text-sm shadow-xs">
            QA
          </div>
          <span className="tracking-tight text-blue-600">Enterprise QA</span>
        </Link>

        {/* Project Switcher & New Project Button */}
        <div className="flex items-center gap-2 bg-gray-50 p-1 rounded-lg border border-gray-200">
          <Select
            value={activeProjectId}
            onChange={switchProject}
            placeholder={t("project.select_placeholder")}
            loading={loading}
            options={projectOptions}
            className="w-56"
            variant="borderless"
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            size="small"
            onClick={() => dispatch(setCreateProjectModalOpen(true))}
            className="bg-blue-600 hover:bg-blue-500 font-medium"
          >
            {t("project.create_button")}
          </Button>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center gap-1">
          <Link
            href="/"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-all ${
              pathname === "/"
                ? "bg-blue-50 text-blue-600 font-semibold"
                : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
            }`}
          >
            <MessageOutlined />
            Chat
          </Link>
          <Link
            href="/ingest"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-all ${
              pathname === "/ingest"
                ? "bg-blue-50 text-blue-600 font-semibold"
                : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
            }`}
          >
            <FileTextOutlined />
            Quản lý tài liệu
          </Link>
        </nav>
      </div>

      {/* Right Action Icons: i18n & User Profile */}
      <Space size="middle">
        <Dropdown
          menu={{
            items: [
              { key: "vi", label: "Tiếng Việt (VI)", onClick: () => toggleLanguage("vi") },
              { key: "en", label: "English (EN)", onClick: () => toggleLanguage("en") },
            ],
          }}
          placement="bottomRight"
        >
          <Button icon={<GlobalOutlined />} type="text" className="text-gray-600 uppercase font-semibold">
            {currentLang}
          </Button>
        </Dropdown>

        <Avatar icon={<UserOutlined />} className="bg-blue-600 cursor-pointer" />
      </Space>
    </Header>
  );
}

