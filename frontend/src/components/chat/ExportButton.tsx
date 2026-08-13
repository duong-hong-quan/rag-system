"use client";

import type { ExportFormat, QueryResponse } from "@/types/api";
import { Button } from "@/components/ui/Button";

interface ExportButtonProps {
  response: QueryResponse;
  query: string;
}

/** Client-side generation for now (implementation plan §3d step 12) — swap
 * for a call to /export once the endpoint is wired up, without changing
 * this component's props. */
function buildExportContent(query: string, response: QueryResponse, format: ExportFormat): string {
  if (format === "json") {
    return JSON.stringify({ query, answer: response.answer, citations: response.citations }, null, 2);
  }
  const lines = [
    `# Query\n${query}\n`,
    `# Answer\n${response.answer}\n`,
    "# Citations",
    ...response.citations.map((c) => `[${c.marker_index}] ${c.snippet} (doc: ${c.document_id})`),
  ];
  return lines.join("\n");
}

function download(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function ExportButton({ response, query }: ExportButtonProps) {
  const handleExport = (format: ExportFormat) => {
    const content = buildExportContent(query, response, format);
    download(`answer.${format === "json" ? "json" : "md"}`, content, format === "json" ? "application/json" : "text/markdown");
  };

  return (
    <div className="flex gap-2">
      <Button variant="secondary" onClick={() => handleExport("markdown")}>
        Export Markdown
      </Button>
      <Button variant="secondary" onClick={() => handleExport("json")}>
        Export JSON
      </Button>
    </div>
  );
}
