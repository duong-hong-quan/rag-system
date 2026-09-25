"use client";

import { useEffect } from "react";
import { Alert, Badge, Button, Card, Form, Input, Progress, Space, Tag, Upload } from "antd";
import {
  CloudSyncOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  LockOutlined,
  SyncOutlined,
  SettingOutlined,
  UploadOutlined,
  ApiOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useOpenProjectSync } from "../hooks/useOpenProjectSync";

interface OpenProjectSyncCardProps {
  projectId: string;
}

export function OpenProjectSyncCard({ projectId }: OpenProjectSyncCardProps) {
  const { t } = useTranslation();
  const [form] = Form.useForm();
  const {
    config,
    loading,
    syncing,
    testingConnection,
    progress,
    jobMessage,
    activeJob,
    wireguardInfo,
    uploadingVpn,
    uploadWireGuard,
    deleteWireGuard,
    saveConfig,
    triggerSync,
    testConnection,
  } = useOpenProjectSync(projectId);

  const handleTestConnection = async () => {
    const values = form.getFieldsValue();
    if (!values.base_url) return;
    await testConnection({
      base_url: values.base_url,
      openproject_project_identifier: values.openproject_project_identifier,
      api_key: values.api_key || "",
    });
  };

  useEffect(() => {
    if (config) {
      form.setFieldsValue({
        base_url: config.base_url,
        api_key: config.api_key,
        openproject_project_identifier: config.openproject_project_identifier,
      });
    } else {
      form.resetFields();
    }
  }, [config, form]);

  return (
    <Card
      title={
        <Space>
          <CloudSyncOutlined className="text-blue-600 text-lg" />
          <span>{t("openproject.title")}</span>
        </Space>
      }
      extra={
        config && (
          <Space>
            <Tag icon={<CheckCircleOutlined />} color="processing">
              {t("openproject.cron_active")}
            </Tag>
            <Tag icon={<LockOutlined />} color="blue">
              internal
            </Tag>
          </Space>
        )
      }
      className="shadow-xs rounded-2xl border border-gray-200"
    >
      <p className="text-sm text-gray-500 mb-4">{t("openproject.subtitle")}</p>

      <Alert
        message={t("openproject.security_notice")}
        type="info"
        showIcon
        className="mb-4"
      />

      <Form
        form={form}
        layout="vertical"
        onFinish={saveConfig}
        initialValues={{
          base_url: "https://community.openproject.org",
          api_key: "",
          openproject_project_identifier: "",
        }}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Form.Item
            name="base_url"
            label={t("openproject.base_url")}
            rules={[{ required: true, message: "Please input OpenProject Base URL" }]}
          >
            <Input placeholder="https://your-openproject-instance.com" size="large" />
          </Form.Item>

          <Form.Item
            name="openproject_project_identifier"
            label={t("openproject.identifier")}
            rules={[{ required: true, message: "Please input OpenProject Identifier" }]}
          >
            <Input placeholder="e.g. sales-rag-project" size="large" />
          </Form.Item>
        </div>

        <Form.Item
          name="api_key"
          label={t("openproject.api_key")}
          rules={[{ required: true, message: "Please input API key or access token" }]}
        >
          <Input.Password placeholder="Enter OpenProject API token" size="large" />
        </Form.Item>

        {(syncing || (progress > 0 && progress < 100)) && (
          <div className="p-3 bg-blue-50/80 border border-blue-100 rounded-xl space-y-1.5 mb-4">
            <div className="flex justify-between items-center text-xs font-semibold text-blue-900">
              <span className="flex items-center gap-1.5">
                <SyncOutlined spin className="text-blue-600" />
                <span>{jobMessage || "Đang xử lý đồng bộ Work Packages..."}</span>
              </span>
              <span className="font-mono">{progress}%</span>
            </div>
            <Progress
              percent={progress}
              status={activeJob?.status === "failed" ? "exception" : "active"}
              strokeColor="#2563eb"
              showInfo={false}
              size="small"
            />
          </div>
        )}

        {/* WireGuard VPN Configuration Box */}
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 mb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <LockOutlined className="text-blue-600 text-sm" />
              <span className="text-xs font-bold text-slate-800">{t("openproject.vpn_title")}</span>
            </div>
            {wireguardInfo?.has_config ? (
              <Tag color="success" icon={<CheckCircleOutlined />}>{t("openproject.vpn_status_configured")}</Tag>
            ) : (
              <Tag color="default">{t("openproject.vpn_status_missing")}</Tag>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            {t("openproject.vpn_desc")}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Upload
              accept=".conf,.txt"
              showUploadList={false}
              beforeUpload={(file) => {
                void uploadWireGuard(file);
                return false;
              }}
            >
              <Button size="small" icon={<UploadOutlined />} loading={uploadingVpn}>
                {wireguardInfo?.has_config ? t("openproject.vpn_update_button") : t("openproject.vpn_upload_button")}
              </Button>
            </Upload>
            {wireguardInfo?.has_config && (
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                loading={uploadingVpn}
                onClick={() => void deleteWireGuard()}
              >
                {t("openproject.vpn_remove_button")}
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-gray-100">
          <div>
            {config?.last_synced_at ? (
              <span className="text-xs text-gray-500">
                {t("openproject.last_synced")}{" "}
                <strong className="text-gray-700">
                  {new Date(config.last_synced_at).toLocaleString()}
                </strong>
              </span>
            ) : (
              <span className="text-xs text-gray-400">{t("openproject.never_synced")}</span>
            )}
          </div>

          <Space wrap>
            <Button
              type="default"
              icon={<ApiOutlined />}
              loading={testingConnection}
              onClick={handleTestConnection}
            >
              Kiểm tra kết nối
            </Button>

            <Button
              type="default"
              htmlType="submit"
              icon={<SettingOutlined />}
              loading={loading}
            >
              {t("openproject.save_config")}
            </Button>

            <Button
              type="primary"
              icon={<SyncOutlined spin={syncing} />}
              loading={syncing}
              onClick={triggerSync}
            >
              {t("openproject.sync_now")}
            </Button>
          </Space>
        </div>
      </Form>
    </Card>
  );
}
