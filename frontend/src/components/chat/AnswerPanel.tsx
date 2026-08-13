import type { ReactNode } from "react";
import type { Citation, QueryResponse } from "@/types/api";
import { AbstentionNotice } from "@/components/chat/AbstentionNotice";
import { ConfidenceBadge } from "@/components/chat/ConfidenceBadge";

const MARKER_PATTERN = /\[(\d+)\]/g;

interface AnswerPanelProps {
  response: QueryResponse;
  activeCitation: number | null;
  onCitationClick: (markerIndex: number) => void;
}

/**
 * Parses inline `[n]` markers into clickable refs synced with
 * CitationSidebar — mirrors backend/src/ragapp/generation/citation_mapper.py
 * so both sides agree on what a "marker" means.
 */
function renderAnswerWithCitations(
  text: string,
  citations: Citation[],
  activeCitation: number | null,
  onCitationClick: (markerIndex: number) => void,
) {
  const byMarker = new Map(citations.map((c) => [c.marker_index, c]));
  const segments: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  MARKER_PATTERN.lastIndex = 0;
  while ((match = MARKER_PATTERN.exec(text)) !== null) {
    const markerIndex = Number(match[1]);
    if (match.index > lastIndex) segments.push(text.slice(lastIndex, match.index));
    lastIndex = match.index + match[0].length;

    if (!byMarker.has(markerIndex)) {
      segments.push(match[0]);
      continue;
    }
    const isActive = activeCitation === markerIndex;
    segments.push(
      <button
        key={`${markerIndex}-${match.index}`}
        onClick={() => onCitationClick(markerIndex)}
        className={`mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-pill px-1 text-xs
          font-semibold transition-fast ${
            isActive ? "bg-accent text-white" : "bg-accent-subtle text-accent hover:opacity-80"
          }`}
        aria-label={`Jump to citation ${markerIndex}`}
      >
        {markerIndex}
      </button>,
    );
  }
  segments.push(text.slice(lastIndex));
  return segments;
}

export function AnswerPanel({ response, activeCitation, onCitationClick }: AnswerPanelProps) {
  if (response.abstained) {
    return <AbstentionNotice message={response.answer} />;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <ConfidenceBadge confidence={response.confidence} />
      </div>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg-primary">
        {renderAnswerWithCitations(response.answer, response.citations, activeCitation, onCitationClick)}
      </p>
    </div>
  );
}
