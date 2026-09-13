import type { Citation } from "@/types/api";
import { CitationCard } from "@/components/chat/CitationCard";

interface CitationSidebarProps {
  citations: Citation[];
  activeCitation: number | null;
  onSelect: (markerIndex: number) => void;
}

export function CitationSidebar({ citations, activeCitation, onSelect }: CitationSidebarProps) {
  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-black/10 dark:border-white/10 bg-canvas/30">
      {/* Drawer Header */}
      <div className="flex items-center justify-between border-b border-black/10 dark:border-white/10 px-4 py-3.5 bg-surface/50 backdrop-blur-xs">
        <div className="flex items-center gap-2">
          <svg className="w-4 h-4 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
            />
          </svg>
          <span className="text-xs font-bold uppercase tracking-wider text-fg-primary">
            Nguồn trích dẫn
          </span>
        </div>
        <span className="inline-flex items-center justify-center rounded-full bg-accent/10 px-2 py-0.5 text-xs font-semibold text-accent">
          {citations.length}
        </span>
      </div>

      {/* Cards List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {citations.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 text-center text-fg-muted space-y-2 p-4">
            <p className="text-xs">Chưa có trích dẫn nào cho lượt trả lời này.</p>
          </div>
        ) : (
          citations.map((citation) => (
            <CitationCard
              key={citation.marker_index}
              citation={citation}
              active={activeCitation === citation.marker_index}
              onClick={() => onSelect(citation.marker_index)}
            />
          ))
        )}
      </div>
    </aside>
  );
}

