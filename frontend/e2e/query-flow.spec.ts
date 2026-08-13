import { test, expect } from "@playwright/test";

// Runs against the mock API by default (NEXT_PUBLIC_API_MODE=mock) so this
// suite doesn't depend on a live backend — see implementation plan §3d step 17.

test("submit a query and see a cited answer", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("Ask a question about your documents…").fill("What is the compliance policy?");
  await page.getByRole("button", { name: "Ask" }).click();

  await expect(page.getByText(/compliance policy/i)).toBeVisible();
  await expect(page.getByText(/Sources \(\d+\)/)).toBeVisible();
});

test("abstention path shows a distinct notice, not an error", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("Ask a question about your documents…").fill("please abstain on this one");
  await page.getByRole("button", { name: "Ask" }).click();

  await expect(page.getByText("Abstained")).toBeVisible();
});
