import type { Citation } from "@/modules/shared/types/api";

const MOCK_ADMIN_USER = {
  id: "u-mock-admin",
  email: "superadmin@tgl-sol.com",
  name: "Lewis Nguyen",
  avatar: null,
  role: "Super Admin",
  system_role: "Super Admin",
  department: "AI Engineering",
  domain: "tgl-sol.com",
  auth_provider: "google",
  approval_status: "approved",
};

const MOCK_PROJECTS = [
  {
    id: "proj-core-1",
    name: "TGL Enterprise Core",
    description: "Enterprise architecture, security compliance, and operational runbooks.",
    created_at: "2026-09-01T08:00:00Z",
  },
  {
    id: "proj-hr-2",
    name: "HR & Legal Policy Hub",
    description: "Corporate governance, onboarding handbooks, and contract templates.",
    created_at: "2026-10-01T08:00:00Z",
  },
];

const MOCK_DOCUMENTS = [
  {
    id: "doc-iso-1",
    title: "Enterprise_Compliance_Policy_ISO27001.pdf",
    version_count: 2,
    latest_version_number: 2,
    latest_access_tag: "confidential",
    latest_uploaded_at: "2026-11-10T10:00:00Z",
  },
  {
    id: "doc-sla-2",
    title: "SRE_Incident_SLA_Matrix_2026.xlsx",
    version_count: 1,
    latest_version_number: 1,
    latest_access_tag: "internal",
    latest_uploaded_at: "2026-11-12T08:30:00Z",
  },
];

const MOCK_CITATIONS: Citation[] = [
  {
    schema_version: 2,
    marker_index: 1,
    passage_id: "p-mock-1",
    document_id: "ver-iso-2",
    snippet: "All encryption keys and compliance policy credentials must rotate every 90 days via centralized KMS.",
    access_tag: "confidential",
    score: 0.95,
    document: {
      document_id: "doc-iso-1",
      version_id: "ver-iso-2",
      title: "Enterprise Compliance Policy ISO27001",
      file_name: "Enterprise_Compliance_Policy_ISO27001.pdf",
      source_format: "pdf",
    },
    locator: {
      kind: "page",
      page_start: 4,
      page_end: 4,
      bbox: [0.1, 0.2, 0.9, 0.35],
    },
    breadcrumb: ["Section 4: Cryptography", "4.2 Key Rotation"],
    flags: [],
  },
  {
    schema_version: 2,
    marker_index: 2,
    passage_id: "p-mock-2",
    document_id: "ver-sla-1",
    snippet: "P0 critical production incidents require 5-minute response and 30-minute mitigation.",
    access_tag: "internal",
    score: 0.89,
    document: {
      document_id: "doc-sla-2",
      version_id: "ver-sla-1",
      title: "SRE Incident SLA Matrix 2026",
      file_name: "SRE_Incident_SLA_Matrix_2026.xlsx",
      source_format: "xlsx",
    },
    locator: {
      kind: "sheet",
      sheet: "SLA_Matrix",
      range: "B4:E5",
      row_start: 4,
      row_end: 5,
      header_range: "B3:E3",
      section_path: ["Operations", "Incident Response"],
      item_key: "SLA-P0",
    },
    breadcrumb: ["SLA_Matrix", "B4:E5"],
    snippet_table: {
      headers: ["Severity", "Response SLA", "Resolution SLA", "Owner"],
      rows: [
        ["P0 - Critical", "5 mins", "30 mins", "SRE On-Call"],
        ["P1 - Major", "15 mins", "2 hours", "Platform Lead"],
      ],
      row_numbers: [4, 5],
    },
    flags: [],
  },
];

let mockCorpusEpoch = 0;
const mockQueryCache = new Map<string, { answer: string; citations: Citation[]; abstained: boolean; confidence: number }>();

function buildMockPdfBytes(): Uint8Array {
  const streamText = "BT /F1 12 Tf 50 730 Td (Enterprise Compliance Policy ISO27001 - Key Rotation 90 Days) Tj ET";
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${streamText.length} >>\nstream\n${streamText}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

function getMockUser() {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem("tgl_rag_user");
      if (raw) return JSON.parse(raw);
    } catch {
      // fallback
    }
  }
  return MOCK_ADMIN_USER;
}

export async function handleMockApiFetch(input: string, init?: RequestInit): Promise<Response> {
  const parsed = new URL(input, "http://localhost");
  const path = parsed.pathname.replace(/^\/api/, "") || "/";
  const method = (init?.method || "GET").toUpperCase();

  if (path === "/health") return jsonResponse({ status: "ok", mode: "mock" });

  if (path === "/auth/config") {
    return jsonResponse({
      google_client_id: null,
      allowed_domains: ["tgl-sol.com"],
      app_title: "TGL Solutions RAG Pro",
      app_subtitle: "Enterprise Multi-Tenant RAG Knowledge Base",
      logo_url: "/logo.svg",
      logo_icon_url: "/logo-icon.svg",
      support_email: "support@tgl-sol.com",
    });
  }
  if (path === "/auth/me") return jsonResponse(getMockUser());
  if (path === "/auth/login" || path === "/auth/google" || path === "/auth/refresh") {
    return jsonResponse({ access_token: "mock-jwt", token_type: "bearer", user: getMockUser() });
  }
  if (path === "/auth/logout") return jsonResponse({ message: "Logged out" });

  if (path === "/projects" && method === "GET") return jsonResponse(MOCK_PROJECTS);
  if (path === "/projects" && method === "POST") {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    return jsonResponse({
      id: `proj-${Date.now()}`,
      name: body.name || "New Project",
      description: body.description || null,
      created_at: new Date().toISOString(),
    });
  }
  if (path === "/projects/stats/summary" || /^\/projects\/[^/]+\/stats$/.test(path)) {
    return jsonResponse({ project_id: "proj-core-1", total_documents: 2, total_chunks: 148, total_members: 4 });
  }
  if (/^\/projects\/[^/]+\/my-permissions$/.test(path)) {
    const user = getMockUser();
    const roleStr = String(user?.role || "").toLowerCase();
    const isViewer = roleStr === "viewer";
    const explicitActions = Array.isArray(user?.actions) ? (user.actions as string[]) : null;
    return jsonResponse({
      project_id: "proj-core-1",
      role: isViewer ? "viewer" : roleStr || "project_manager",
      actions: explicitActions ?? (isViewer ? ["project:read", "document:read", "rag:query"] : ["*"]),
    });
  }
  if (path === "/projects/documents/system-catalog") return jsonResponse([]);
  if (/^\/projects\/[^/]+\/documents$/.test(path)) return jsonResponse(MOCK_DOCUMENTS);
  if (/^\/documents\/[^/]+\/versions$/.test(path)) {
    if (path.includes("/doc-sla-2/")) {
      return jsonResponse([
        {
          id: "ver-sla-1",
          version_number: 1,
          access_tag: "internal",
          original_filename: "SRE_Incident_SLA_Matrix_2026.xlsx",
          source_format: "xlsx",
          size_bytes: 163840,
          created_at: "2026-11-12T08:30:00Z",
        },
      ]);
    }
    return jsonResponse([
      {
        id: "ver-iso-2",
        version_number: 2,
        access_tag: "confidential",
        original_filename: "Enterprise_Compliance_Policy_ISO27001.pdf",
        source_format: "pdf",
        size_bytes: 524288,
        created_at: "2026-11-10T10:00:00Z",
      },
    ]);
  }
  if (/^\/documents\/[^/]+\/versions\/[^/]+\/sheet-grid$/.test(path)) {
    return jsonResponse({
      sheet: "SLA_Matrix",
      range: "B4:E5",
      window: { row_start: 3, col_start: 2, row_end: 5, col_end: 5 },
      columns: [
        { index: 2, letter: "B", width: 130 },
        { index: 3, letter: "C", width: 130 },
        { index: 4, letter: "D", width: 130 },
        { index: 5, letter: "E", width: 160 },
      ],
      rows: [
        {
          index: 3,
          cells: [
            { col: 2, value: "Severity" },
            { col: 3, value: "Response SLA" },
            { col: 4, value: "Resolution SLA" },
            { col: 5, value: "Owner" },
          ],
        },
        {
          index: 4,
          cells: [
            { col: 2, value: "P0 - Critical" },
            { col: 3, value: "5 mins" },
            { col: 4, value: "30 mins" },
            { col: 5, value: "SRE On-Call" },
          ],
        },
        {
          index: 5,
          cells: [
            { col: 2, value: "P1 - Major" },
            { col: 3, value: "15 mins" },
            { col: 4, value: "2 hours" },
            { col: 5, value: "Platform Lead" },
          ],
        },
      ],
      merges: [],
      highlight: { row_start: 4, col_start: 2, row_end: 5, col_end: 5 },
      header_row: 3,
      truncated: false,
    });
  }
  const urlMatch = path.match(/^\/documents\/([^/]+)\/versions\/([^/]+)\/url$/);
  if (urlMatch) {
    return jsonResponse({
      url: `/logo.svg?doc=${encodeURIComponent(urlMatch[1] ?? "")}&ver=${encodeURIComponent(urlMatch[2] ?? "")}`,
      expires_in_seconds: 900,
    });
  }
  if (/^\/documents\/[^/]+\/versions\/[^/]+\/file$/.test(path)) {
    const bytes = buildMockPdfBytes();
    return new Response(bytes.buffer as ArrayBuffer, {
      status: 200,
      headers: { "Content-Type": "application/pdf" },
    });
  }

  if (path.startsWith("/ingest")) {
    if (method === "POST") {
      mockCorpusEpoch += 1;
      return jsonResponse({ job_id: "job-mock-1", status: "done", stage: "completed", progress: 100 });
    }
    if (/^\/ingest\/(jobs\/)?job-mock-1$/.test(path)) {
      return jsonResponse({
        job_id: "job-mock-1",
        status: "done",
        stage: "completed",
        progress: 100,
        total_chunks: 4,
        chunks_processed: 4,
        document_id: "doc-iso-1",
        version_id: "ver-iso-2",
      });
    }
    return jsonResponse({ jobs: [], total: 0 });
  }

  if (/^\/projects\/[^/]+\/members$/.test(path)) {
    return jsonResponse([
      {
        id: "m-1",
        project_id: "proj-core-1",
        name: "Lewis Nguyen",
        email: "superadmin@tgl-sol.com",
        role: "Project Lead",
        department: "AI Engineering",
        tags: ["public", "internal", "confidential"],
        status: "active",
        created_at: "2026-09-01T08:00:00Z",
        last_active_at: "2026-11-14T02:00:00Z",
      },
    ]);
  }
  if (/^\/projects\/[^/]+\/available-users$/.test(path)) return jsonResponse([]);
  if (/^\/projects\/[^/]+\/tags$/.test(path)) {
    return jsonResponse([
      { id: "t-1", project_id: null, name: "public", description: "Public documents", color: "emerald", is_custom: false, members_count: 4, documents_count: 1 },
      { id: "t-2", project_id: null, name: "internal", description: "Internal project documents", color: "blue", is_custom: false, members_count: 3, documents_count: 1 },
      { id: "t-3", project_id: null, name: "confidential", description: "Executive confidential", color: "rose", is_custom: false, members_count: 1, documents_count: 1 },
    ]);
  }

  if (path === "/conversations" && method === "GET") return jsonResponse([]);
  if (path === "/conversations" && method === "POST") {
    return jsonResponse({
      id: "conv-mock-1",
      title: "Mock Conversation",
      user_id: "u-mock-admin",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  }
  if (/^\/conversations\/[^/]+$/.test(path)) {
    if (method === "DELETE") return jsonResponse({ status: "deleted" });
    return jsonResponse({
      id: "conv-mock-1",
      title: "Mock Conversation",
      user_id: "u-mock-admin",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      messages: [],
    });
  }

  if (path === "/query/stream" || path === "/query") {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    const q = String(body.query || "");
    if (q.includes("__simulate_500__")) {
      return jsonResponse({ detail: "Simulated upstream inference failure" }, 503);
    }

    const user = getMockUser();
    const cacheKey = `${body.project_id || "default"}|${mockCorpusEpoch}|${user?.role || "admin"}|${q.trim().toLowerCase()}`;
    const cachedEntry = mockQueryCache.get(cacheKey);
    const isCacheHit = Boolean(cachedEntry);

    const shouldAbstain = /abstain|không có thông tin|ngoài phạm vi/i.test(q);
    const isCodeCitation = q.includes("__code_citation__");
    const answerText = cachedEntry
      ? cachedEntry.answer
      : shouldAbstain
        ? "Insufficient grounded evidence was found in the current project repository to answer this question safely."
        : isCodeCitation
          ? "Key rotation is enforced every 90 days [1]. Use `arr[1]` or:\n```ts\nconst policy = rules[1];\n```"
          : "According to the compliance policy [1], encryption keys rotate every 90 days, and P0 incidents have a 5-minute response SLA [2].";
    const citations = cachedEntry ? cachedEntry.citations : shouldAbstain ? [] : MOCK_CITATIONS;
    const confidence = cachedEntry ? cachedEntry.confidence : shouldAbstain ? 0.12 : 0.94;

    if (!cachedEntry) {
      mockQueryCache.set(cacheKey, {
        answer: answerText,
        citations,
        abstained: shouldAbstain,
        confidence,
      });
    }

    const timings = isCacheHit ? { cache_lookup: 0.4, retrieve: 0, generate: 0 } : { retrieve: 48, generate: 120 };

    if (path === "/query") {
      return jsonResponse(
        {
          query_id: `q-mock-${Date.now()}`,
          conversation_id: body.conversation_id || "conv-mock-1",
          answer: answerText,
          citations,
          abstained: shouldAbstain,
          confidence,
          cache_hit: isCacheHit,
          stage_timings_ms: timings,
        },
        200,
        { "X-RAG-Cache": isCacheHit ? "HIT" : "MISS" },
      );
    }

    if (q.includes("__slow_stream__")) {
      const encoder = new TextEncoder();
      const signal = init?.signal;
      const stream = new ReadableStream({
        async start(controller) {
          const waitAbortable = (ms: number) =>
            new Promise<boolean>((resolve) => {
              if (signal?.aborted) {
                resolve(true);
                return;
              }
              const timer = setTimeout(() => resolve(false), ms);
              signal?.addEventListener(
                "abort",
                () => {
                  clearTimeout(timer);
                  resolve(true);
                },
                { once: true },
              );
            });

          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: "stage", stage: "retrieve", message: "Retrieving grounded passages..." })}\n\n`,
            ),
          );
          if (await waitAbortable(200)) {
            controller.error(new DOMException("Aborted", "AbortError"));
            return;
          }
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ type: "token", content: "Streaming partial " })}\n\n`),
          );
          if (await waitAbortable(4000)) {
            controller.error(new DOMException("Aborted", "AbortError"));
            return;
          }
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream", "X-RAG-Cache": "MISS" },
      });
    }

    const ssePayload = [
      `data: ${JSON.stringify({ type: "stage", stage: "retrieve", message: "Retrieving grounded passages..." })}`,
      `data: ${JSON.stringify({ type: "sources", sources: citations })}`,
      `data: ${JSON.stringify({ type: "token", content: answerText })}`,
      `data: ${JSON.stringify({
        type: "done",
        query_id: `q-mock-${Date.now()}`,
        conversation_id: body.conversation_id || "conv-mock-1",
        answer: answerText,
        citations,
        abstained: shouldAbstain,
        confidence,
        cache_hit: isCacheHit,
        stage_timings_ms: timings,
      })}`,
      "",
    ].join("\n\n");

    return new Response(ssePayload, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "X-RAG-Cache": isCacheHit ? "HIT" : "MISS",
      },
    });
  }

  if (path === "/feedback") return jsonResponse({ status: "ok" });
  if (path.startsWith("/notifications")) {
    if (method === "GET") return jsonResponse({ items: [], unread_count: 0 });
    return jsonResponse({ status: "ok" });
  }
  if (path.startsWith("/openproject/service-status")) {
    return jsonResponse({ is_configured: false, is_healthy: true, mode: "mock", message: "Mock worker ready" });
  }
  if (path.startsWith("/openproject/vpn-config/")) {
    return jsonResponse({ status: "none", message: "No VPN configured", has_config: false });
  }
  if (path.startsWith("/openproject/config/")) return jsonResponse({ detail: "Not found" }, 404);
  if (path.startsWith("/openproject/sync/status/")) {
    return jsonResponse({
      job_id: "none",
      project_id: "proj-core-1",
      status: "idle",
      progress: 0,
      message: "",
      tickets_processed: 0,
      tickets_updated: 0,
      total_tickets: 0,
    });
  }

  if (path === "/admin/users") {
    const pendingUser = {
      id: "u-mock-pending",
      email: "pending.member@tgl-sol.com",
      name: "Tran Thi Minh",
      avatar: null,
      role: "Viewer",
      system_role: "Viewer",
      department: "Customer Success",
      domain: "tgl-sol.com",
      auth_provider: "google",
      approval_status: "pending",
      created_at: "2026-11-13T09:00:00Z",
    };
    return jsonResponse({
      users: [MOCK_ADMIN_USER, pendingUser],
      total: 2,
      counts: { total: 2, pending: 1, approved: 1, rejected: 0, suspended: 0 },
    });
  }
  if (path === "/admin/audit-logs") {
    return jsonResponse({
      logs: [
        {
          id: "audit-1",
          actor_email: "superadmin@tgl-sol.com",
          action: "user.role.updated",
          target_type: "user",
          target_id: "u-mock-pending",
          details: { previous_role: "Viewer", new_role: "Member" },
          created_at: "2026-11-14T01:30:00Z",
        },
      ],
      total: 1,
    });
  }
  if (path === "/admin/settings") {
    return jsonResponse({
      app_title: "TGL Solutions RAG Pro",
      app_subtitle: "Studio Enterprise",
      logo_url: "/logo.svg",
      logo_icon_url: "/logo-icon.svg",
      allowed_domains: ["tgl-sol.com"],
      support_email: "support@tgl-sol.com",
    });
  }
  if (path === "/system/pipeline-config") {
    return jsonResponse({
      embedding_model: "BAAI/bge-m3",
      embedding_dim: 1024,
      flat_chunk_words: 384,
      flat_chunk_overlap_words: 57,
      structured_chunk_max_words: 300,
      retrieval_backend: "hybrid",
      lexical_backend: "bm25_full",
      retrieval_top_k: 50,
      aggregate_retrieval_top_k: 60,
      rrf_k: 20,
      bm25_weight: 1.0,
      dense_weight: 0.5,
      reranker: "cross_encoder",
      reranker_model: "BAAI/bge-reranker-v2-m3",
      rerank_candidates: 20,
      rerank_top_k: 15,
      aggregate_rerank_top_k: 25,
      guardrail_tau: 0.51,
      guardrail_score_effective: true,
    });
  }
  if (path === "/admin/security/matrix") {
    return jsonResponse({ roles: [], actions: [], matrix: {} });
  }

  return jsonResponse({ status: "ok" });
}
