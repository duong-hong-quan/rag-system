import { test, expect } from "@playwright/test";
import {
  assertCleanLayout,
  attachRuntimeMonitors,
  waitForAppReady,
} from "./helpers/ui-audit";

test.describe("Authentication Portal, Open Redirect Protection & Startup Flow", () => {
  test("renders /login without overflow at 360x740, switches theme/locale, and blocks Open Redirect", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    // 1. Sub-380px mobile viewport on /login?reason=session_expired&redirect=https://evil.com
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/login?reason=session_expired&redirect=https%3A%2F%2Fevil.com%2Fphish");
    await waitForAppReady(page);

    await expect(page.getByTestId("login-tab-google")).toBeVisible();
    await expect(page.getByTestId("login-tab-admin")).toBeVisible();
    await expect(page.getByTestId("theme-toggle")).toBeVisible();
    await assertCleanLayout(page);

    // 2. Toggle Dark Mode on /login
    await page.getByTestId("theme-toggle").click();
    await page.getByText(/Giao diện Tối|Dark theme/i).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await assertCleanLayout(page);

    // 3. Submit Local Admin login -> Open Redirect URL must be sanitized to internal route (/admin), never evil.com
    await page.getByTestId("login-tab-admin").click();
    await page.getByTestId("admin-username-input").fill("superadmin");
    await page.getByTestId("admin-password-input").fill("Admin@123456");
    await page.getByTestId("admin-login-submit").click();

    await expect(page).toHaveURL(/\/admin$/);
    expect(page.url()).not.toContain("evil.com");
    await assertCleanLayout(page);

    monitors.assertClean();
  });

  test("preserves valid internal redirect path after login and loads Dashboard cleanly", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.goto("/login?reason=session_expired&redirect=%2Fdocuments%3Ftab%3Dupload");
    await waitForAppReady(page);

    await page.getByTestId("login-tab-admin").click();
    await page.getByTestId("admin-username-input").fill("superadmin");
    await page.getByTestId("admin-password-input").fill("Admin@123456");
    await page.getByTestId("admin-login-submit").click();

    await expect(page).toHaveURL(/\/documents\?tab=upload/);
    await waitForAppReady(page);
    await expect(page.getByTestId("ingest-target-select")).toBeVisible();
    await assertCleanLayout(page);

    // Navigate to Dashboard / and verify clean startup state
    await page.locator('a[href="/"]').first().click();
    await expect(page).toHaveURL(/\/$/);
    await waitForAppReady(page);
    await assertCleanLayout(page);

    monitors.assertClean();
  });
});
