import { test, expect } from "@playwright/test";
import {
  assertCleanLayout,
  attachRuntimeMonitors,
  waitForAppReady,
} from "./helpers/ui-audit";

test.describe("RBAC Route Guards & Action-Level Gating (Viewer Role)", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem(
        "tgl_rag_user",
        JSON.stringify({
          id: "u-viewer-rbac",
          email: "viewer@tgl-sol.com",
          name: "Viewer Auditor",
          role: "Viewer",
          system_role: "Viewer",
          department: "Compliance Audit",
          domain: "tgl-sol.com",
          approval_status: "approved",
        }),
      );
    });
  });

  test("blocks Viewer direct URL access to /members, /settings, and /admin via PageAccessGuard", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    for (const restrictedRoute of ["/members", "/settings", "/admin"]) {
      await page.goto(restrictedRoute);
      await waitForAppReady(page);
      await expect(page.getByTestId("page-access-denied")).toBeVisible();
      await assertCleanLayout(page);
    }

    monitors.assertClean();
  });

  test("hides Project Creation and Upload CTAs for Viewer while keeping /documents and /chat accessible", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.goto("/");
    await waitForAppReady(page);

    // Open ProjectDropdown -> "+ Create Project" must be hidden for Viewer
    await page.getByTestId("project-dropdown-trigger").click();
    await expect(page.getByTestId("create-project-button")).toHaveCount(0);
    await assertCleanLayout(page);

    // Navigate to /documents -> Repository accessible, Quick Upload button hidden
    await page.goto("/documents");
    await waitForAppReady(page);
    await expect(page.getByTestId("document-row-doc-iso-1")).toBeVisible();
    await expect(page.getByTestId("documents-quick-upload-btn")).toHaveCount(0);
    await assertCleanLayout(page);

    // Navigate to /chat -> Viewer can query RAG normally
    await page.goto("/chat");
    await waitForAppReady(page);
    await expect(page.getByTestId("chat-input")).toBeVisible();
    await assertCleanLayout(page);

    monitors.assertClean();
  });
});
