import type { ConversationItem } from "@/types/api";
import { ConversationListItem } from "@/components/chat/ConversationListItem";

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
  return (
    <aside className="flex w-64 shrink-0 flex-col gap-2 border-r border-black/5 p-3 bg-surface-raised/30">
      <button
        type="button"
        onClick={onNewChat}
        className="flex items-center justify-center gap-2 w-full rounded-lg bg-surface border border-black/10 px-3 py-2 text-sm font-medium text-fg-primary shadow-sm hover:bg-surface-raised transition-all"
      >
        <svg className="w-4 h-4 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
        </svg>
        <span>Cuộc trò chuyện mới</span>
      </button>

      <div className="flex flex-col gap-1 overflow-y-auto flex-1 pt-2">
        <span className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-fg-muted">
          Lịch sử trò chuyện
        </span>
        {conversations.length === 0 && (
          <p className="px-3 text-xs text-fg-muted italic pt-2">Chưa có lịch sử chat.</p>
        )}
        {conversations.map((item) => (
          <ConversationListItem
            key={item.id}
            title={item.title}
            active={item.id === activeId}
            onClick={() => onSelect(item.id)}
            onDelete={() => onDelete(item.id)}
          />
        ))}
      </div>
    </aside>
  );
}
