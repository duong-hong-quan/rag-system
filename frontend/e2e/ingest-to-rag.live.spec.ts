import { test, expect } from "@playwright/test";
import {
  assertCleanLayout,
  attachRuntimeMonitors,
  buildValidPdfBuffer,
  waitForAppReady,
} from "./helpers/ui-audit";

const LIVE_API_URL = "http://127.0.0.1:8108/api";

test.describe.serial(
  "Full-Stack Live E2E: Document Embed -> Hybrid Retrieval -> PDF Preview Cache -> Multi-Layer Cache & Chaos",
  () => {
    const uniqueToken = `POL-E2E-${Date.now()}`;
    const pdfFilename = `ZeroTrust_KeyRotation_${uniqueToken}.pdf`;
    const confidentialFilename = `Exec_Board_M_A_${uniqueToken}.md`;
    let activeProjectId = "";
    let uploadedPdfDocId = "";
    let uploadedPdfVersionId = "";

    test.beforeAll(async ({ request }) => {
      const res = await request.post(`${LIVE_API_URL}/test/reset`);
      expect(res.ok()).toBe(true);
      const projects = await (await request.get(`${LIVE_API_URL}/projects`)).json();
      expect(projects.length).toBeGreaterThan(0);
      activeProjectId = projects[0].id;
    });

    test("AC-01: embeds real PDF & confidential Markdown on /documents, auto-updates chunk metrics, and deduplicates SHA-256 re-uploads", async ({
      page,
      request,
    }) => {
      const monitors = attachRuntimeMonitors(page);

      await page.goto("/documents?tab=upload");
      await waitForAppReady(page);
      await assertCleanLayout(page);

      // Initial empty corpus metrics
      await expect(page.getByTestId("stat-total-docs")).toHaveText("0");
      await expect(page.getByTestId("stat-total-chunks")).toHaveText("0");

      // 1. Stage & upload real multi-line PDF tagged `internal`
      const pdfBytes = buildValidPdfBuffer([
        `TGL Enterprise Security Standard ${uniqueToken}`,
        `Mandatory Rule: Cryptographic master keys under ${uniqueToken} must rotate every 45 days using HSM vault quorum.`,
        "Incident Escalation: Any unauthorized vault token access triggers automatic revocation within 120 seconds.",
      ]);

      await page.getByTestId("ingest-tag-internal").click();
      await page.getByTestId("ingest-file-input").setInputFiles({
        name: pdfFilename,
        mimeType: "application/pdf",
        buffer: pdfBytes,
      });

      await page.getByTestId("ingest-start-batch-btn").click();

      // Wait for job card to transition to `done`
      const jobCard = page.getByTestId("ingest-job-card").first();
      await expect(jobCard).toBeVisible();
      await expect(jobCard).toHaveAttribute("data-job-status", "done", { timeout: 15_000 });

      // Top metric cards auto-refresh without F5 reload
      await expect(page.getByTestId("stat-total-docs")).toHaveText("1");
      await expect(page.getByTestId("stat-total-chunks")).not.toHaveText("0");

      const healthAfterFirst = await (await request.get(`${LIVE_API_URL}/health`)).json();
      expect(healthAfterFirst.documents).toBe(1);
      expect(healthAfterFirst.chunks).toBeGreaterThan(0);
      const chunksAfterFirstPdf = healthAfterFirst.chunks as number;

      // Resolve created document_id & version_id
      const docsList = await (
        await request.get(`${LIVE_API_URL}/projects/${activeProjectId}/documents`)
      ).json();
      expect(docsList).toHaveLength(1);
      uploadedPdfDocId = docsList[0].id;
      const versionsList = await (
        await request.get(`${LIVE_API_URL}/documents/${uploadedPdfDocId}/versions`)
      ).json();
      uploadedPdfVersionId = versionsList[0].id;

      // 2. Content-Hash Deduplication: re-uploading exact same PDF bytes as new version of same doc does NOT duplicate chunks
      await page.getByTestId("ingest-target-select").selectOption(uploadedPdfDocId);
      await page.getByTestId("ingest-file-input").setInputFiles({
        name: pdfFilename,
        mimeType: "application/pdf",
        buffer: pdfBytes,
      });
      await page.getByTestId("ingest-start-batch-btn").click();
      await expect(page.getByTestId("ingest-job-card").first()).toHaveAttribute(
        "data-job-status",
        "done",
        { timeout: 15_000 },
      );

      const healthAfterDedup = await (await request.get(`${LIVE_API_URL}/health`)).json();
      expect(healthAfterDedup.chunks).toBe(chunksAfterFirstPdf);

      // 3. Also upload a `confidential` Markdown document for RBAC cache isolation testing
      await page.getByTestId("ingest-target-select").selectOption("__new__");
      await page.getByTestId("ingest-tag-confidential").click();
      const mdContent = [
        `# Executive Acquisition Memo ${uniqueToken}-CONF`,
        "",
        `Project Aurora acquisition valuation ceiling is strictly USD 42,500,000 under code ${uniqueToken}-CONF.`,
      ].join("\n");
      await page.getByTestId("ingest-file-input").setInputFiles({
        name: confidentialFilename,
        mimeType: "text/markdown",
        buffer: Buffer.from(mdContent, "utf8"),
      });
      await page.getByTestId("ingest-start-batch-btn").click();
      await expect(page.getByTestId("ingest-job-card").first()).toHaveAttribute(
        "data-job-status",
        "done",
        { timeout: 15_000 },
      );
      await expect(page.getByTestId("stat-total-docs")).toHaveText("2");

      await assertCleanLayout(page);
      monitors.assertClean();
    });

    test("AC-02, AC-03 & AC-04: queries embedded PDF on /chat, caches PDF preview bytes, hits backend RAG cache, enforces RBAC isolation, and invalidates on corpus mutation", async ({
      page,
      request,
    }) => {
      const monitors = attachRuntimeMonitors(page);

      let pdfFileNetworkFetches = 0;
      const ragCacheHeaders: string[] = [];

      page.on("response", (res) => {
        if (res.url().includes(`/versions/${uploadedPdfVersionId}/file`)) {
          pdfFileNetworkFetches += 1;
        }
        if (res.url().includes("/query/stream")) {
          ragCacheHeaders.push(res.headers()["x-rag-cache"] || "");
        }
      });

      await page.goto("/chat");
      await waitForAppReady(page);
      await assertCleanLayout(page);

      const queryText = `How often must cryptographic master keys rotate under ${uniqueToken}?`;
      const input = page.getByTestId("chat-input");
      await input.fill(queryText);
      await page.getByTestId("chat-submit-button").click();

      // Grounded answer cites the newly embedded PDF [1]
      const firstAssistant = page.getByTestId("assistant-message-bubble").first();
      await expect(firstAssistant).toContainText("45 days", { timeout: 15_000 });
      await expect(firstAssistant.getByTestId("cache-hit-badge")).toHaveCount(0);
      expect(ragCacheHeaders[0]).toBe("MISS");

      // Citation [1] renders and opens live PDF preview canvas in CitationPanel
      const marker1 = firstAssistant.getByTestId("citation-marker-1").first();
      await expect(marker1).toBeVisible();
      await marker1.click();

      const panel = page.getByTestId("citation-panel");
      await expect(panel).toBeVisible();
      await expect(panel.locator("canvas").first()).toBeVisible({ timeout: 15_000 });

      // Client-side pdfDocumentCache check: switching view list <-> visual does NOT re-fetch PDF bytes
      expect(pdfFileNetworkFetches).toBe(1);
      await panel.getByRole("button", { name: /Danh sách|List/i }).first().click();
      await panel.getByRole("button", { name: /Trực quan|Visual|Live/i }).first().click();
      await expect(panel.locator("canvas").first()).toBeVisible();
      expect(pdfFileNetworkFetches).toBe(1);

      const healthAfterPdf = await (await request.get(`${LIVE_API_URL}/health`)).json();
      expect(healthAfterPdf.object_fetches[uploadedPdfVersionId]).toBe(1);

      // AC-03: Repeat exact query in a new session -> X-RAG-Cache: HIT + UI cache-hit-badge!
      await page.getByTestId("chat-new-session").click();
      await input.fill(queryText);
      await page.getByTestId("chat-submit-button").click();

      const cachedAssistant = page.getByTestId("assistant-message-bubble").first();
      await expect(cachedAssistant).toContainText("45 days");
      await expect(cachedAssistant.getByTestId("cache-hit-badge")).toBeVisible();
      expect(ragCacheHeaders[1]).toBe("HIT");

      // AC-04 (Part A - Zero Cross-Role Cache Poisoning):
      // Admin queries confidential M&A doc -> populates Admin cache
      const confQuery = `What is the Project Aurora acquisition valuation ceiling under ${uniqueToken}-CONF?`;
      const adminConfRes = await request.post(`${LIVE_API_URL}/query`, {
        headers: { "x-user-id": "u-e2e-admin" },
        data: { query: confQuery, project_id: activeProjectId },
      });
      expect(adminConfRes.ok()).toBe(true);
      const adminConfBody = await adminConfRes.json();
      expect(adminConfBody.abstained).toBe(false);
      expect(adminConfBody.answer).toContain("42,500,000");

      // Restricted Viewer (`public` tag only) sends identical query -> MUST NOT hit Admin cache; must abstain!
      const viewerConfRes = await request.post(`${LIVE_API_URL}/query`, {
        headers: { "x-user-id": "restricted-viewer" },
        data: { query: confQuery, project_id: activeProjectId },
      });
      expect(viewerConfRes.ok()).toBe(true);
      expect(viewerConfRes.headers()["x-rag-cache"]).toBe("MISS");
      const viewerConfBody = await viewerConfRes.json();
      expect(viewerConfBody.cache_hit).toBe(false);
      expect(viewerConfBody.abstained).toBe(true);
      expect(viewerConfBody.answer).not.toContain("42,500,000");

      // AC-04 (Part B - Instant Epoch Invalidation on Document Mutation):
      // Ingesting a new document in the project bumps project_epoch -> next identical query is a fresh MISS
      const mutIngest = await request.post(`${LIVE_API_URL}/ingest`, {
        multipart: {
          project_id: activeProjectId,
          access_tag: "public",
          file: {
            name: "Public_Addendum.md",
            mimeType: "text/markdown",
            buffer: Buffer.from(
              "# Public Addendum\nUpdated operational contacts for SRE team.",
              "utf8",
            ),
          },
        },
      });
      expect(mutIngest.status()).toBe(202);
      const mutJobId = (await mutIngest.json()).job_id as string;

      // Poll job until done so invalidate_project_query_cache has fired
      await expect
        .poll(async () => {
          const jr = await request.get(`${LIVE_API_URL}/ingest/jobs/${mutJobId}`);
          return (await jr.json()).status;
        })
        .toBe("done");

      // Repeating `queryText` after corpus mutation MUST be X-RAG-Cache: MISS!
      await page.getByTestId("chat-new-session").click();
      await input.fill(queryText);
      await page.getByTestId("chat-submit-button").click();
      await expect(page.getByTestId("assistant-message-bubble").first()).toContainText("45 days");
      await expect(
        page.getByTestId("assistant-message-bubble").first().getByTestId("cache-hit-badge"),
      ).toHaveCount(0);
      expect(ragCacheHeaders[2]).toBe("MISS");

      await assertCleanLayout(page);
      monitors.assertClean();
    });

    test("AC-06: survives malformed/empty/unsupported uploads and mid-flight job cancellation with zero backend crashes", async ({
      page,
      request,
    }) => {
      const monitors = attachRuntimeMonitors(page);

      // 1. 0-byte empty file -> HTTP 400 (never 500)
      const emptyRes = await request.post(`${LIVE_API_URL}/ingest`, {
        multipart: {
          project_id: activeProjectId,
          access_tag: "internal",
          file: {
            name: "empty.md",
            mimeType: "text/markdown",
            buffer: Buffer.alloc(0),
          },
        },
      });
      expect(emptyRes.status()).toBe(400);

      // 2. Unsupported `.exe` binary -> HTTP 400 (never 500)
      const exeRes = await request.post(`${LIVE_API_URL}/ingest`, {
        multipart: {
          project_id: activeProjectId,
          access_tag: "internal",
          file: {
            name: "malware.exe",
            mimeType: "application/octet-stream",
            buffer: Buffer.from("MZ-fake-binary", "utf8"),
          },
        },
      });
      expect(exeRes.status()).toBe(400);

      // 3. Corrupt `.pdf` bytes via UI -> job transitions cleanly to `failed` (zero unhandled crash)
      await page.goto("/documents?tab=upload");
      await waitForAppReady(page);

      await page.getByTestId("ingest-file-input").setInputFiles({
        name: "corrupted_payload.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("NOT_A_VALID_PDF_HEADER_RANDOM_BYTES_12345", "utf8"),
      });
      await page.getByTestId("ingest-start-batch-btn").click();

      const failedCard = page.getByTestId("ingest-job-card").first();
      await expect(failedCard).toHaveAttribute("data-job-status", "failed", { timeout: 15_000 });

      // 4. Slow background ingestion cancelled mid-flight -> stays `cancelled` and commits zero chunks
      const healthBeforeCancel = await (await request.get(`${LIVE_API_URL}/health`)).json();
      const slowIngest = await request.post(`${LIVE_API_URL}/ingest?delay_ms=3000`, {
        multipart: {
          project_id: activeProjectId,
          access_tag: "internal",
          file: {
            name: "slow_cancellable_doc.md",
            mimeType: "text/markdown",
            buffer: Buffer.from("# Slow Doc\nShould be cancelled before vector commit.", "utf8"),
          },
        },
      });
      expect(slowIngest.status()).toBe(202);
      const slowJobId = (await slowIngest.json()).job_id as string;

      const cancelRes = await request.post(`${LIVE_API_URL}/ingest/jobs/${slowJobId}/cancel`);
      expect(cancelRes.ok()).toBe(true);

      const cancelledDetail = await (
        await request.get(`${LIVE_API_URL}/ingest/jobs/${slowJobId}`)
      ).json();
      expect(cancelledDetail.status).toBe("cancelled");

      // Wait briefly to confirm background task does NOT overwrite `cancelled` with `done`
      await page.waitForTimeout(600);
      const afterWaitDetail = await (
        await request.get(`${LIVE_API_URL}/ingest/jobs/${slowJobId}`)
      ).json();
      expect(afterWaitDetail.status).toBe("cancelled");

      // Backend remains 100% healthy and chunk count was not polluted by cancelled/corrupt jobs
      const healthAfterChaos = await (await request.get(`${LIVE_API_URL}/health`)).json();
      expect(healthAfterChaos.status).toBe("ok");
      expect(healthAfterChaos.chunks).toBe(healthBeforeCancel.chunks);

      await assertCleanLayout(page);
      monitors.assertClean();
    });
  },
);
