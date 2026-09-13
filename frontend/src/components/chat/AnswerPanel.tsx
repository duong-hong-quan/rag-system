import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Citation, QueryResponse } from "@/types/api";
import { AbstentionNotice } from "@/components/chat/AbstentionNotice";
import { ConfidenceBadge } from "@/components/chat/ConfidenceBadge";

interface AnswerPanelProps {
  response: QueryResponse;
  activeCitation: number | null;
  onCitationClick: (markerIndex: number) => void;
}

export function AnswerPanel({ response, activeCitation, onCitationClick }: AnswerPanelProps) {
  if (response.abstained) {
    return <AbstentionNotice message={response.answer} />;
  }

  // Preprocess [n] markers into markdown links [n](#cite-n)
  const preparedMarkdown = response.answer.replace(/\[(\d+)\]/g, "[$1](#cite-$1)");
  const citationMap = new Map(response.citations.map((c) => [c.marker_index, c]));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <ConfidenceBadge confidence={response.confidence} />
      </div>

      <div className="prose prose-sm dark:prose-invert max-w-none text-fg-primary leading-relaxed space-y-2">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: ({ children }: { children?: ReactNode }) => (
              <h1 className="text-lg font-bold text-fg-primary mt-4 mb-2">{children}</h1>
            ),
            h2: ({ children }: { children?: ReactNode }) => (
              <h2 className="text-base font-bold text-fg-primary mt-3 mb-1.5">{children}</h2>
            ),
            h3: ({ children }: { children?: ReactNode }) => (
              <h3 className="text-sm font-semibold text-fg-primary mt-3 mb-1">{children}</h3>
            ),
            p: ({ children }: { children?: ReactNode }) => <p className="mb-2.5 last:mb-0">{children}</p>,
            ul: ({ children }: { children?: ReactNode }) => (
              <ul className="list-disc list-inside space-y-1 mb-3 pl-1">{children}</ul>
            ),
            ol: ({ children }: { children?: ReactNode }) => (
              <ol className="list-decimal list-inside space-y-1 mb-3 pl-1">{children}</ol>
            ),
            li: ({ children }: { children?: ReactNode }) => (
              <li className="text-sm text-fg-primary leading-normal">{children}</li>
            ),
            strong: ({ children }: { children?: ReactNode }) => (
              <strong className="font-semibold text-fg-primary">{children}</strong>
            ),
            code: ({ children }: { children?: ReactNode }) => (
              <code className="rounded bg-black/5 dark:bg-white/10 px-1.5 py-0.5 text-xs font-mono text-accent">
                {children}
              </code>
            ),
            a: ({ href, children }: { href?: string; children?: ReactNode }) => {
              if (href?.startsWith("#cite-")) {
                const markerIndex = Number(href.replace("#cite-", ""));
                const isActive = activeCitation === markerIndex;
                const hasCitation = citationMap.has(markerIndex);

                if (!hasCitation) {
                  return <span className="text-xs text-fg-muted">[{markerIndex}]</span>;
                }

                return (
                  <button
                    type="button"
                    onClick={() => onCitationClick(markerIndex)}
                    className={`inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 mx-0.5 rounded-full text-[11px] font-semibold transition-all align-baseline cursor-pointer ${
                      isActive
                        ? "bg-accent text-white shadow-xs scale-105"
                        : "bg-accent/10 text-accent hover:bg-accent/20"
                    }`}
                    title={`Xem nguồn tham khảo [${markerIndex}]`}
                  >
                    {markerIndex}
                  </button>
                );
              }
              return (
                <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent underline">
                  {children}
                </a>
              );
            },
          }}
        >
          {preparedMarkdown}
        </ReactMarkdown>
      </div>
    </div>
  );
}

