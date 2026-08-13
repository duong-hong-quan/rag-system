import type { Citation } from "@/types/api";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";

interface CitationCardProps {
  citation: Citation;
  active: boolean;
  onClick: () => void;
}

export function CitationCard({ citation, active, onClick }: CitationCardProps) {
  return (
    <Card
      onClick={onClick}
      role="button"
      tabIndex={0}
      className={`cursor-pointer space-y-2 ${active ? "ring-2 ring-accent" : ""}`}
      style={active ? { backgroundColor: "var(--citation-highlight)" } : undefined}
    >
      <div className="flex items-center justify-between">
        <span className="flex h-5 min-w-5 items-center justify-center rounded-pill bg-accent-subtle px-1 text-xs font-semibold text-accent">
          {citation.marker_index}
        </span>
        <Badge tone="neutral">{citation.access_tag}</Badge>
      </div>
      <p className="text-sm text-fg-secondary">{citation.snippet}</p>
      <p className="font-mono text-xs text-fg-muted">doc: {citation.document_id}</p>
    </Card>
  );
}
