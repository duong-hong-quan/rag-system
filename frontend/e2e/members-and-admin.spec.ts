import { test, expect } from "@playwright/test";
import {
  assertCleanLayout,
  attachRuntimeMonitors,
  waitForAppReady,
} from "./helpers/ui-audit";

test.describe("Members Governance Notice & Super Admin Responsive Console", () => {
  test("renders honest Audit Governance notice on /members Audit Logs tab without fabricated rows", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.goto("/members");
    await waitForAppReady(page);
    await assertCleanLayout(page);

    await page.getByTestId("members-tab-logs").click();
    const auditPanel = page.getByTestId("members-audit-panel");
    await expect(auditPanel).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Audit Verified");
    await assertCleanLayout(page);

    monitors.assertClean();
  });

  test("scopes /admin KPI cards to Users tab, keeps Role badges single-line, and prevents mobile overflow at 390x844", async ({
    page,
  }) => {
    const monitors = attachRuntimeMonitors(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin");
    await waitForAppReady(page);
    await assertCleanLayout(page);

    // 1. User KPI stat cards visible on Users tab, hidden on Audit & Matrix tabs
    await expect(page.getByText(/Tổng tài khoản|Total Users/i).first()).toBeVisible();

    // Role badge ("Super Admin") must stay single-line (height <= 30px)
    const superAdminBadge = page.locator("table span", { hasText: "Super Admin" }).first();
    await expect(superAdminBadge).toBeVisible();
    const badgeBox = await superAdminBadge.boundingBox();
    expect(badgeBox).not.toBeNull();
    if (badgeBox) {
      expect(badgeBox.height).toBeLessThanOrEqual(30);
    }

    // Switch to Audit tab -> User KPI cards disappear
    await page.getByTestId("admin-tab-audit").click();
    await expect(page.getByText(/Tổng tài khoản|Total Users/i)).toHaveCount(0);
    await assertCleanLayout(page);

    // 2. Mobile 390x844 viewport on /admin Users & Audit tabs -> zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId("admin-tab-users").click();
    await assertCleanLayout(page);

    await page.getByTestId("admin-tab-audit").click();
    await assertCleanLayout(page);

    monitors.assertClean();
  });
});
