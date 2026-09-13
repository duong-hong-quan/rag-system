import { Button, Typography } from "antd";
import { PlusOutlined, MessageOutlined, DeleteOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import type { ConversationItem } from "@/modules/shared/types/api";

const { Text } = Typography;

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
    <aside className="flex w-64 shrink-0 flex-col gap-3 border-r border-gray-200 p-3 bg-gray-50/50">
      <Button
        type="primary"
        icon={<PlusOutlined />}
        onClick={onNewChat}
        size="large"
        block
        className="bg-blue-600 hover:bg-blue-500 font-semibold shadow-xs"
      >
        {t("chat.new_chat")}
      </Button>

      <div className="flex flex-col gap-1 overflow-y-auto flex-1 pt-1">
        <Text className="px-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-gray-400">
          {t("chat.history_title")}
        </Text>
        {conversations.length === 0 && (
          <Text className="px-2 text-xs text-gray-400 italic pt-2">
            {t("chat.no_conversations")}
          </Text>
        )}
        {conversations.map((item) => {
          const isActive = item.id === activeId;
          return (
            <div
              key={item.id}
              onClick={() => onSelect(item.id)}
              className={`group flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
                isActive
                  ? "bg-blue-50 text-blue-600 font-semibold shadow-2xs"
                  : "text-gray-700 hover:bg-gray-200/60 hover:text-gray-900"
              }`}
            >
              <div className="flex items-center gap-2 truncate">
                <MessageOutlined className={isActive ? "text-blue-600" : "text-gray-400"} />
                <span className="truncate">{item.title}</span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(item.id);
                }}
                className="opacity-0 group-hover:opacity-100 p-1 hover:text-red-500 transition-opacity"
                title="Xóa hội thoại"
              >
                <DeleteOutlined />
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
