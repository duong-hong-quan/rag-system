import type { Citation } from "@/types/api";
import { CitationCard } from "@/components/chat/CitationCard";

interface CitationSidebarProps {
  citations: Citation[];
  activeCitation: number | null;
  onSelect: (markerIndex: number) => void;
}

export function CitationSidebar({ citations, activeCitation, onSelect }: CitationSidebarProps) {
  return (
    <aside className="flex w-80 shrink-0 flex-col gap-3 overflow-y-auto border-l border-black/5 p-4">
      <span className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
        Sources ({citations.length})
      </span>
      {citations.length === 0 && (
        <p className="text-sm text-fg-muted">No citations yet — ask a question to see sources here.</p>
      )}
      {citations.map((citation) => (
        <CitationCard
          key={citation.marker_index}
          citation={citation}
          active={activeCitation === citation.marker_index}
          onClick={() => onSelect(citation.marker_index)}
        />
      ))}
    </aside>
  );
}
