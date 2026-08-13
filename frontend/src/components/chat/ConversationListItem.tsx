interface ConversationListItemProps {
  query: string;
  active: boolean;
  onClick: () => void;
}

export function ConversationListItem({ query, active, onClick }: ConversationListItemProps) {
  return (
    <button
      onClick={onClick}
      className={`w-full truncate rounded-md px-3 py-2 text-left text-sm transition-fast ${
        active ? "bg-accent-subtle text-accent" : "text-fg-secondary hover:bg-surface-raised"
      }`}
      title={query}
    >
      {query}
    </button>
  );
}
