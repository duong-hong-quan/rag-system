"use client";

import { Modal, Form, Input, Select, message } from "antd";
import { useTranslation } from "react-i18next";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { setCreateProjectModalOpen } from "@/modules/shared/store/uiSlice";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import type { AccessTag } from "@/modules/shared/types/api";

export function ProjectModal() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const open = useAppSelector((state) => state.ui.createProjectModalOpen);
  const { createNewProject, loading } = useProjects();
  const [form] = Form.useForm();

  const handleCancel = () => {
    form.resetFields();
    dispatch(setCreateProjectModalOpen(false));
  };

  const handleFinish = async (values: {
    name: string;
    description?: string;
    default_access_tag?: AccessTag;
  }) => {
    try {
      await createNewProject({
        name: values.name,
        description: values.description,
      });
      message.success(t("project.success_create"));
      handleCancel();
    } catch (err: any) {
      message.error(err.message || t("project.create_failed", "Không thể tạo dự án"));
    }
  };

  return (
    <Modal
      title={t("project.create_title")}
      open={open}
      onCancel={handleCancel}
      onOk={() => form.submit()}
      confirmLoading={loading}
      okText={t("project.submit")}
      cancelText={t("project.cancel")}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={handleFinish}
        initialValues={{ default_access_tag: "internal" }}
        className="mt-4"
      >
        <Form.Item
          name="name"
          label={t("project.name_label")}
          rules={[{ required: true, message: t("project.name_required", "Vui lòng nhập tên dự án") }]}
        >
          <Input placeholder={t("project.name_placeholder")} size="large" />
        </Form.Item>

        <Form.Item name="description" label={t("project.desc_label")}>
          <Input.TextArea
            rows={3}
            placeholder={t("project.desc_placeholder")}
          />
        </Form.Item>

        <Form.Item name="default_access_tag" label={t("project.security_label")}>
          <Select
            size="large"
            options={[
              { label: t("project.security_public"), value: "public" },
              { label: t("project.security_internal"), value: "internal" },
              { label: t("project.security_confidential"), value: "confidential" },
            ]}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
