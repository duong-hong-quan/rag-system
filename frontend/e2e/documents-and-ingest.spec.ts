import { test, expect } from "@playwright/test";
import {
  assertCleanLayout,
  attachRuntimeMonitors,
  waitForAppReady,
} from "./helpers/ui-audit";

test.describe("Document Repository, /ingest Canonical Redirect, URL Filter Sync & Row Preview", () => {
  test("redirects /ingest cleanly to /documents?tab=upload", async ({ page }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.goto("/ingest");
    await waitForAppReady(page);
    await expect(page).toHaveURL(/\/documents\?tab=upload/);
    await expect(page.getByTestId("ingest-target-select")).toBeVisible();
    await assertCleanLayout(page);

    monitors.assertClean();
  });

  test("syncs ?q= filter, renders empty-filter recovery state, and opens clicked row's exact document version", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.addInitScript(() => {
      (window as unknown as { __openedUrls: string[] }).__openedUrls = [];
      window.open = ((url?: string | URL) => {
        (window as unknown as { __openedUrls: string[] }).__openedUrls.push(String(url || ""));
        return null;
      }) as typeof window.open;
    });

    // 1. Visiting /documents?q=NONEXISTENT_XYZ renders filter-specific empty state (NOT empty repo state)
    await page.goto("/documents?q=NONEXISTENT_XYZ");
    await waitForAppReady(page);

    const emptyFilter = page.getByTestId("documents-empty-filter");
    await expect(emptyFilter).toBeVisible();
    await assertCleanLayout(page);

    // Clicking "Clear filters" restores both mock documents
    await emptyFilter.locator("button").click();
    await expect(page.getByTestId("document-row-doc-iso-1")).toBeVisible();
    await expect(page.getByTestId("document-row-doc-sla-2")).toBeVisible();

    // 2. While Row 1 (doc-iso-1) is selected by default, clicking preview on Row 2 (doc-sla-2) must open Row 2's version!
    await page.getByTestId("document-preview-doc-sla-2").click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __openedUrls: string[] }).__openedUrls),
      )
      .toEqual([expect.stringContaining("doc=doc-sla-2&ver=ver-sla-1")]);

    await assertCleanLayout(page);
    monitors.assertClean();
  });
});
