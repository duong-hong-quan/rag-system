/**
 * Canned responses so the entire chat UI can be built and tested before a
 * real backend exists (implementation plan §3d step 6 — the critical
 * unblock for parallel frontend work).
 */

import type { QueryResponse } from "@/types/api";

const CANNED_RESPONSE: QueryResponse = {
  query_id: "mock-query-1",
  answer:
    "The compliance policy requires all access requests to confidential systems to be logged with a timestamp, requester identity, and resource accessed [1]. Emergency access may bypass approval but must be logged retroactively within 24 hours [1]. On-call rotation is scheduled through the internal scheduling tool [2].",
  citations: [
    {
      marker_index: 1,
      passage_id: "stub-1",
      document_id: "stub-doc-1",
      snippet:
        "All access requests to confidential systems must be logged with a timestamp, requester identity, and the resource accessed.",
      access_tag: "public",
    },
    {
      marker_index: 2,
      passage_id: "stub-2",
      document_id: "stub-doc-2",
      snippet: "Internal wiki: on-call rotation is handled via the scheduling tool.",
      access_tag: "internal",
    },
  ],
  abstained: false,
  confidence: 0.87,
  stage_timings_ms: {
    rewrite: 12,
    hybrid_retrieval: 340,
    rerank: 610,
    generation: 2100,
  },
};

const ABSTENTION_RESPONSE: QueryResponse = {
  query_id: "mock-query-abstain",
  answer:
    "I don't have strong enough supporting evidence in the corpus to answer this confidently, so I'm abstaining rather than guessing.",
  citations: [],
  abstained: true,
  confidence: 0.18,
  stage_timings_ms: { rewrite: 10, hybrid_retrieval: 300, rerank: 580, generation: 0 },
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function mockRunQuery(query: string): Promise<QueryResponse> {
  await delay(600);
  if (query.toLowerCase().includes("abstain")) {
    return { ...ABSTENTION_RESPONSE, query_id: crypto.randomUUID() };
  }
  return { ...CANNED_RESPONSE, query_id: crypto.randomUUID() };
}
