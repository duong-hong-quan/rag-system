interface ConversationListItemProps {
  title: string;
  active: boolean;
  onClick: () => void;
  onDelete?: () => void;
}

export function ConversationListItem({
  title,
  active,
  onClick,
  onDelete,
}: ConversationListItemProps) {
  return (
    <div
      className={`group flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-all cursor-pointer ${
        active
          ? "bg-accent-subtle text-accent font-medium shadow-sm"
          : "text-fg-secondary hover:bg-surface-raised hover:text-fg-primary"
      }`}
      onClick={onClick}
      title={title}
    >
      <span className="truncate flex-1">{title}</span>
      {onDelete && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="opacity-0 group-hover:opacity-100 rounded p-1 text-fg-muted hover:bg-red-500/10 hover:text-red-600 transition-opacity"
          title="Xóa cuộc trò chuyện"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
            />
          </svg>
        </button>
      )}
    </div>
  );
}
