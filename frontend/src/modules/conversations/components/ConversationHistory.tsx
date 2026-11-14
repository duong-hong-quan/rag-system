import { useTranslation } from "react-i18next";
import type { ConversationItem } from "@/modules/shared/types/api";

interface ConversationHistoryProps {
  conversations: ConversationItem[];
  activeId: string | null;
  onSelect: (id: string | null) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
}

export function ConversationHistory({
  conversations,
  activeId,
  onSelect,
  onNewChat,
  onDelete,
}: ConversationHistoryProps) {
  const { t } = useTranslation();

  return (
    <aside className="flex w-64 shrink-0 flex-col gap-3 border-r border-outline-variant/30 p-3 bg-surface-container-low">
      <button
        type="button"
        onClick={onNewChat}
        className="w-full py-2.5 px-4 rounded-lg bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold shadow-xs inline-flex items-center justify-center gap-1.5 transition-colors"
      >
        <span className="material-symbols-outlined text-[18px]">add</span>
        <span>{t("chat.new_chat")}</span>
      </button>

      <div className="flex flex-col gap-1 overflow-y-auto flex-1 pt-1">
        <span className="px-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
          {t("chat.history_title")}
        </span>
        {conversations.length === 0 && (
          <span className="px-2 text-xs text-on-surface-variant italic pt-2">
            {t("chat.no_conversations")}
          </span>
        )}
        {conversations.map((item) => {
          const isActive = item.id === activeId;
          return (
            <div
              key={item.id}
              onClick={() => onSelect(item.id)}
              className={`group flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
                isActive
                  ? "bg-primary/10 text-primary font-semibold shadow-2xs"
                  : "text-on-surface hover:bg-surface-container-high"
              }`}
            >
              <div className="flex items-center gap-2 truncate">
                <span
                  className={`material-symbols-outlined text-[16px] ${
                    isActive ? "text-primary" : "text-on-surface-variant"
                  }`}
                >
                  chat_bubble
                </span>
                <span className="truncate">{item.title}</span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(item.id);
                }}
                className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 p-1 hover:text-error transition-opacity"
                title={t("playground.delete_thread")}
              >
                <span className="material-symbols-outlined text-[16px]">delete</span>
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
