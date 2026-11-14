"use client";

import { Modal, Form, Input, message } from "antd";
import { useTranslation } from "react-i18next";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { setCreateProjectModalOpen } from "@/modules/shared/store/uiSlice";
import { useProjects } from "@/modules/projects/hooks/useProjects";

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
  }) => {
    try {
      await createNewProject({
        name: values.name.trim(),
        description: values.description?.trim() || undefined,
      });
      message.success(t("project.success_create", "Đã tạo dự án mới thành công"));
      handleCancel();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      message.error(msg || t("project.create_failed", "Không thể tạo dự án"));
    }
  };

  return (
    <Modal
      title={t("project.create_title", "Tạo dự án RAG mới")}
      open={open}
      onCancel={handleCancel}
      onOk={() => form.submit()}
      confirmLoading={loading}
      okText={t("project.submit", "Tạo dự án")}
      cancelText={t("project.cancel", "Hủy")}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={handleFinish}
        className="mt-4"
      >
        <Form.Item
          name="name"
          label={t("project.name_label", "Tên dự án")}
          rules={[{ required: true, message: t("project.name_required", "Vui lòng nhập tên dự án") }]}
        >
          <Input placeholder={t("project.name_placeholder", "Ví dụ: Core RAG Platform")} size="large" />
        </Form.Item>

        <Form.Item name="description" label={t("project.desc_label", "Mô tả dự án")}>
          <Input.TextArea
            rows={3}
            placeholder={t("project.desc_placeholder", "Mô tả ngắn phạm vi tri thức của dự án...")}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
