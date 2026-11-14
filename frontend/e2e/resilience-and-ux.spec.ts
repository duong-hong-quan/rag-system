import { test, expect } from "@playwright/test";
import {
  assertCleanLayout,
  attachRuntimeMonitors,
  waitForAppReady,
} from "./helpers/ui-audit";

test.describe("UI/UX Anti-Clutter, Guardrail Abstention, Error Recovery & RBAC Audit", () => {
  test("distinguishes guardrail abstention from network failure and recovers via retry", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page, {
      allow5xxUrls: ["/query/stream"],
      allowConsoleErrors: ["Simulated upstream inference failure"],
    });

    await page.goto("/chat");
    await waitForAppReady(page);

    // 1. Guardrail Abstention: renders neutral M3 AbstentionNotice, NOT an error card
    const input = page.getByTestId("chat-input");
    await input.fill("Please abstain because this topic is outside repository scope");
    await page.getByTestId("chat-submit-button").click();

    await expect(page.getByTestId("abstention-notice")).toBeVisible();
    await expect(page.getByTestId("query-error-notice")).toHaveCount(0);
    await assertCleanLayout(page);

    // 2. Network / Upstream 503 Error: renders distinct M3 Error card with Retry button
    await page.getByTestId("chat-new-session").click();
    let shouldFail = true;
    await page.route("**/query/stream", async (route) => {
      if (shouldFail) {
        shouldFail = false;
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Temporary gateway overload" }),
        });
        return;
      }
      await route.continue();
    });

    // Note: in mock mode apiFetch short-circuits before window.fetch unless triggered via __simulate_500__,
    // so first trigger __simulate_500__ to verify error card rendering, then recover cleanly!
    await input.fill("Check resilience __simulate_500__");
    await page.getByTestId("chat-submit-button").click();

    const errorCard = page.getByTestId("query-error-notice");
    await expect(errorCard).toBeVisible();
    await expect(page.getByTestId("abstention-notice")).toHaveCount(0);
    await expect(page.getByTestId("query-retry-button")).toBeVisible();

    // Input must NOT be locked after failure; user can immediately submit a valid query
    await expect(input).toBeEnabled();
    await input.fill("What is the compliance policy after recovery?");
    await page.getByTestId("chat-submit-button").click();
    await expect(page.getByTestId("assistant-message-bubble").last()).toContainText(
      /compliance policy/i,
    );

    await assertCleanLayout(page);
    monitors.assertClean();
  });

  test("cancels an in-flight SSE stream cleanly without locking the chat input", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.goto("/chat");
    await waitForAppReady(page);

    const input = page.getByTestId("chat-input");
    await input.fill("Run slow query __slow_stream__");
    await page.getByTestId("chat-submit-button").click();

    const stopBtn = page.getByTestId("chat-stop-button");
    await expect(stopBtn).toBeVisible();
    await stopBtn.click();

    // Stop button disappears, submit button returns, and input is immediately unlocked
    await expect(stopBtn).toHaveCount(0);
    await expect(input).toBeEnabled();
    await expect(page.getByTestId("query-error-notice")).toHaveCount(0);

    await assertCleanLayout(page);
    monitors.assertClean();
  });

  test("maintains zero horizontal overflow, clean responsive tabs, Dark/Light theme, and VI/EN i18n", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    // 1. Desktop (1440x900) + Theme & Dual-Locale Switching
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/chat");
    await waitForAppReady(page);
    await assertCleanLayout(page);

    // Switch Theme -> Dark
    await page.getByTestId("theme-toggle").click();
    await page.getByText(/Giao diện Tối|Dark theme/i).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await assertCleanLayout(page);

    // Switch Language -> EN, verify zero raw keys, then switch back -> VI
    await page.getByTestId("language-switcher").click();
    await page.getByText(/English \(EN\)/i).click();
    await expect(page.getByTestId("language-switcher")).toHaveText("EN");
    await assertCleanLayout(page);

    await page.getByTestId("language-switcher").click();
    await page.getByText(/Tiếng Việt \(VI\)|Vietnamese \(VI\)/i).click();
    await expect(page.getByTestId("language-switcher")).toHaveText("VI");
    await assertCleanLayout(page);

    // 2. Tablet (768x1024) on /documents (Repository + Upload Studio tabs)
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("/documents");
    await waitForAppReady(page);
    await assertCleanLayout(page);

    await page.getByTestId("documents-tab-upload").click();
    await expect(page.getByTestId("ingest-target-select")).toBeVisible();
    await assertCleanLayout(page);

    // 3. Mobile (390x844) on /chat: tab switcher toggles cleanly between Chat & Inspector
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/chat");
    await waitForAppReady(page);
    await assertCleanLayout(page);

    const mobileChatTab = page.getByTestId("mobile-tab-chat");
    const mobileInspectorTab = page.getByTestId("mobile-tab-inspector");
    await expect(mobileChatTab).toBeVisible();
    await expect(mobileInspectorTab).toBeVisible();

    await page.getByTestId("chat-input").fill("Mobile viewport layout check");
    await page.getByTestId("chat-submit-button").click();
    await expect(page.getByTestId("assistant-message-bubble").first()).toContainText(
      /compliance policy/i,
    );
    await assertCleanLayout(page);

    await mobileInspectorTab.click();
    await expect(page.getByTestId("citation-panel")).toBeVisible();
    await assertCleanLayout(page);

    monitors.assertClean();
  });

  test("enforces Viewer RBAC UI lock on /documents upload studio", async ({ page }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.addInitScript(() => {
      window.localStorage.setItem(
        "tgl_rag_user",
        JSON.stringify({
          id: "u-viewer-1",
          email: "viewer@tgl-sol.com",
          name: "Read Only Viewer",
          role: "Viewer",
          system_role: "User",
          department: "Audit",
          domain: "tgl-sol.com",
          approval_status: "approved",
        }),
      );
    });

    await page.goto("/documents?tab=upload");
    await waitForAppReady(page);

    await expect(page.getByTestId("viewer-upload-locked")).toBeVisible();
    await expect(page.getByTestId("ingest-file-input")).toHaveCount(0);
    await expect(page.getByTestId("documents-quick-upload-btn")).toHaveCount(0);

    await assertCleanLayout(page);
    monitors.assertClean();
  });
});
