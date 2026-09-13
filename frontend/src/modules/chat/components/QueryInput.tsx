"use client";

import { useState, type KeyboardEvent } from "react";
import { Input, Button } from "antd";
import { SendOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

const { TextArea } = Input;

interface QueryInputProps {
  onSubmit: (query: string) => void;
  disabled: boolean;
}

export function QueryInput({ onSubmit, disabled }: QueryInputProps) {
  const { t } = useTranslation();
  const [value, setValue] = useState("");

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSubmit(trimmed);
    setValue("");
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="p-4 bg-gradient-to-t from-gray-50 via-gray-50/80 to-transparent pt-6">
      <div className="max-w-3xl mx-auto">
        <div className="relative flex items-center rounded-2xl border border-gray-200 bg-white shadow-md focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100 transition-all p-1.5">
          <TextArea
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("chat.input_placeholder")}
            autoSize={{ minRows: 1, maxRows: 4 }}
            disabled={disabled}
            variant="borderless"
            className="flex-1 px-3 py-1 text-sm text-gray-900 placeholder:text-gray-400"
          />
          <Button
            type="primary"
            icon={<SendOutlined />}
            onClick={submit}
            disabled={disabled || !value.trim()}
            shape="circle"
            size="large"
            className="bg-blue-600 hover:bg-blue-500 shadow-xs ml-1 flex items-center justify-center"
          />
        </div>
        <p className="text-[11px] text-center text-gray-400 mt-2">
          Enterprise Document QA • Tất cả câu trả lời được kiểm tra và trích dẫn trực tiếp từ kho tài liệu.
        </p>
      </div>
    </div>
  );
}


