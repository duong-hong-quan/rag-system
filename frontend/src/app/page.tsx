"use client";

import { useState } from "react";
import { TopBar } from "@/components/layout/TopBar";
import { ConversationHistory } from "@/components/chat/ConversationHistory";
import { QueryInput } from "@/components/chat/QueryInput";
import { AnswerPanel } from "@/components/chat/AnswerPanel";
import { CitationSidebar } from "@/components/chat/CitationSidebar";
import { FeedbackControls } from "@/components/chat/FeedbackControls";
import { ExportButton } from "@/components/chat/ExportButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { runQuery } from "@/lib/api/queryApi";
import type { ConversationTurn } from "@/types/api";

export default function HomePage() {
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const activeTurn = turns.find((t) => t.id === activeId) ?? null;

  const handleSubmit = async (query: string) => {
    setLoading(true);
    setActiveCitation(null);
    try {
      const response = await runQuery(query);
      const turn: ConversationTurn = { id: response.query_id, query, response };
      setTurns((prev) => [turn, ...prev]);
      setActiveId(turn.id);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-screen flex-col bg-canvas">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <ConversationHistory turns={turns} activeId={activeId} onSelect={setActiveId} />

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto p-6">
            {!activeTurn && !loading && (
              <p className="text-sm text-fg-muted">
                Ask a question about your document corpus to get a grounded, cited answer.
              </p>
            )}
            {loading && (
              <div className="space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
              </div>
            )}
            {activeTurn && !loading && (
              <div className="space-y-4">
                <p className="text-sm font-medium text-fg-secondary">{activeTurn.query}</p>
                <AnswerPanel
                  response={activeTurn.response}
                  activeCitation={activeCitation}
                  onCitationClick={setActiveCitation}
                />
                {!activeTurn.response.abstained && (
                  <div className="flex items-center justify-between pt-2">
                    <FeedbackControls queryId={activeTurn.response.query_id} />
                    <ExportButton response={activeTurn.response} query={activeTurn.query} />
                  </div>
                )}
              </div>
            )}
          </div>
          <QueryInput onSubmit={handleSubmit} disabled={loading} />
        </main>

        {activeTurn && !activeTurn.response.abstained && (
          <CitationSidebar
            citations={activeTurn.response.citations}
            activeCitation={activeCitation}
            onSelect={setActiveCitation}
          />
        )}
      </div>
    </div>
  );
}
