"use client";

import { useState, type KeyboardEvent } from "react";
import { Input } from "antd";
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
    <div className="p-4 bg-gradient-to-t from-surface via-surface/80 to-transparent pt-6">
      <div className="max-w-3xl mx-auto">
        <div className="relative flex items-center rounded-2xl border border-outline-variant/30 bg-surface-container-lowest shadow-md focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 transition-all p-1.5">
          <TextArea
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("chat.input_placeholder")}
            autoSize={{ minRows: 1, maxRows: 4 }}
            disabled={disabled}
            variant="borderless"
            className="flex-1 px-3 py-1 text-sm text-on-surface placeholder:text-outline"
          />
          <button
            type="button"
            onClick={submit}
            disabled={disabled || !value.trim()}
            aria-label={t("chat.send_button", "Gửi")}
            className="w-10 h-10 rounded-full bg-primary hover:bg-primary-container text-on-primary shadow-xs ml-1 flex items-center justify-center disabled:opacity-40 transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]">send</span>
          </button>
        </div>
        <p className="text-[11px] text-center text-on-surface-variant mt-2">
          {t("playground.composer_disclaimer")}
        </p>
      </div>
    </div>
  );
}
