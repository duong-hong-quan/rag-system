import { test, expect } from "@playwright/test";
import {
  assertCleanLayout,
  attachRuntimeMonitors,
  waitForAppReady,
} from "./helpers/ui-audit";

test.describe("Shell Navigation, MD3 Dark/Light/System Theme, Dual-Locale Persistence & TopBar", () => {
  test("persists MD3 Dark/Light theme and VI/EN locale across page reloads without Antd deprecation warnings", async ({
    page,
  }) => {
    const warnings: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "warning" || msg.type() === "error") {
        const text = msg.text();
        if (/overlayInnerStyle|overlayClassName|dropdownRender/i.test(text)) {
          warnings.push(text);
        }
      }
    });

    const monitors = attachRuntimeMonitors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await waitForAppReady(page);

    // 1. TopBar height must remain single-line (<= 68px) at 1440x900
    const headerBox = await page.locator("header").first().boundingBox();
    expect(headerBox).not.toBeNull();
    if (headerBox) {
      expect(headerBox.height).toBeLessThanOrEqual(68);
    }

    // 2. Switch Theme -> Dark and verify actual dark RGB background token & reload persistence
    await page.getByTestId("theme-toggle").click();
    await page.getByText(/Giao diện Tối|Dark theme/i).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).not.toBe("rgb(255, 255, 255)");
    expect(darkBg).not.toBe("rgb(248, 250, 252)");

    // 3. Switch Language -> EN and verify html[lang="en"] & reload persistence
    await page.getByTestId("language-switcher").click();
    await page.getByText(/English \(EN\)/i).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("language-switcher")).toHaveText("EN");

    await page.reload();
    await waitForAppReady(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("language-switcher")).toHaveText("EN");
    await assertCleanLayout(page);

    // 4. Open Notifications & Project Dropdown to verify zero Antd overlay deprecation warnings
    await page.getByTestId("project-dropdown-trigger").click();
    await expect(page.getByTestId("create-project-button")).toBeVisible();
    await page.keyboard.press("Escape");

    // 5. TopBar Quick Search Enter navigates to /documents?q=ISO27001
    const searchInput = page.getByTestId("topbar-quick-search");
    await searchInput.fill("ISO27001");
    await searchInput.press("Enter");
    await expect(page).toHaveURL(/\/documents\?q=ISO27001/);
    await assertCleanLayout(page);

    expect(warnings, `Antd deprecated overlay warnings detected: ${warnings.join(" | ")}`).toEqual([]);
    monitors.assertClean();
  });
});
