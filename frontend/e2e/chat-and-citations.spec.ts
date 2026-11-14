import { test, expect } from "@playwright/test";
import {
  assertCleanLayout,
  attachRuntimeMonitors,
  waitForAppReady,
} from "./helpers/ui-audit";

test.describe("RAG Chat Workspace, Citation Deep-Linking, Code-Safe Markers & Cache Hit UX", () => {
  test("redirects /playground to /chat cleanly", async ({ page }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.goto("/playground");
    await waitForAppReady(page);
    await expect(page).toHaveURL(/\/chat$/);
    await expect(page.getByTestId("chat-input")).toBeVisible();
    await assertCleanLayout(page);

    monitors.assertClean();
  });

  test("submits a grounded query, renders confidence badge + PDF & Excel citations, and surfaces cache hit badge on repeat", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/chat");
    await waitForAppReady(page);
    await assertCleanLayout(page);

    const uniquePrompt = `What is the compliance policy and incident SLA? [${Date.now()}]`;
    const input = page.getByTestId("chat-input");
    await input.fill(uniquePrompt);
    await page.getByTestId("chat-submit-button").click();

    const assistantBubble = page.getByTestId("assistant-message-bubble").first();
    await expect(assistantBubble).toContainText(/encryption keys rotate every 90 days/i);

    // Confidence badge renders on grounded response; first query is a cache miss
    await expect(assistantBubble.getByTestId("confidence-badge")).toBeVisible();
    await expect(assistantBubble.getByTestId("cache-hit-badge")).toHaveCount(0);

    // Inline citation markers [1] (PDF) and [2] (Excel) render as interactive pills
    const marker1 = assistantBubble.getByTestId("citation-marker-1");
    const marker2 = assistantBubble.getByTestId("citation-marker-2");
    await expect(marker1).toBeVisible();
    await expect(marker2).toBeVisible();

    // Clicking [2] switches CitationPanel visual preview to Excel SheetPreview ("SLA_Matrix") without 404
    await marker2.click();
    const panel = page.getByTestId("citation-panel");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("P0 - Critical");
    await expect(panel).toContainText("SRE On-Call");

    // Clicking [1] switches back to PDF citation
    await marker1.click();
    await expect(marker1).toHaveAttribute("aria-pressed", "true");
    await assertCleanLayout(page);

    // Start a fresh session and ask the exact same question -> hits tenant-scoped cache
    await page.getByTestId("chat-new-session").click();
    await input.fill(uniquePrompt);
    await page.getByTestId("chat-submit-button").click();

    const cachedBubble = page.getByTestId("assistant-message-bubble").first();
    await expect(cachedBubble).toContainText(/encryption keys rotate every 90 days/i);
    await expect(cachedBubble.getByTestId("cache-hit-badge")).toBeVisible();

    await assertCleanLayout(page);
    monitors.assertClean();
  });

  test("preserves [1] inside inline and fenced code blocks without turning array indices into citation pills", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.goto("/chat");
    await waitForAppReady(page);

    const input = page.getByTestId("chat-input");
    await input.fill(`Verify code-safe citation markers __code_citation__ [${Date.now()}]`);
    await page.getByTestId("chat-submit-button").click();

    const bubble = page.getByTestId("assistant-message-bubble").first();
    await expect(bubble).toContainText(/Key rotation is enforced every 90 days/i);

    // Prose [1] becomes exactly 1 citation marker; inline `arr[1]` and fenced `rules[1]` remain literal code
    await expect(bubble.getByTestId("citation-marker-1")).toHaveCount(1);
    await expect(bubble.locator("code")).toContainText(["arr[1]"]);
    await expect(bubble).toContainText("const policy = rules[1];");

    await assertCleanLayout(page);
    monitors.assertClean();
  });
});
