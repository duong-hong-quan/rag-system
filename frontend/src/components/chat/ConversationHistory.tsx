"use client";

import type { ConversationTurn } from "@/types/api";
import { ConversationListItem } from "@/components/chat/ConversationListItem";

interface ConversationHistoryProps {
  turns: ConversationTurn[];
  activeId: string | null;
  onSelect: (id: string) => void;
}

/**
 * Local-state-only for now (implementation plan §3d step 13) — becomes a
 * real list once the backend supports listing past conversations.
 */
export function ConversationHistory({ turns, activeId, onSelect }: ConversationHistoryProps) {
  return (
    <aside className="flex w-64 shrink-0 flex-col gap-1 overflow-y-auto border-r border-black/5 p-3">
      <span className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-fg-muted">
        History
      </span>
      {turns.length === 0 && (
        <p className="px-3 text-sm text-fg-muted">No queries yet.</p>
      )}
      {turns.map((turn) => (
        <ConversationListItem
          key={turn.id}
          query={turn.query}
          active={turn.id === activeId}
          onClick={() => onSelect(turn.id)}
        />
      ))}
    </aside>
  );
}
