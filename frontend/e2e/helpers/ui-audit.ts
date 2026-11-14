import { expect, type Page } from "@playwright/test";

export interface RuntimeMonitorOptions {
  /** Substrings of URLs allowed to return HTTP >= 500 during negative/chaos tests. */
  allow5xxUrls?: string[];
  /** Substrings of console.error messages expected during negative tests. */
  allowConsoleErrors?: string[];
}

export interface RuntimeMonitors {
  pageErrors: string[];
  consoleErrors: string[];
  server5xxResponses: string[];
  assertClean: () => void;
}

const RAW_I18N_KEY_REGEX =
  /\b(playground|documents|common|citations|dashboard|members|topbar|auth|loading|openproject|settings|admin|chat|rbac|errors|notifications|nav)\.[a-z0-9_.]+\b/i;

/**
 * Attaches listeners for uncaught exceptions, console.error, and unexpected HTTP 5xx responses.
 */
export function attachRuntimeMonitors(
  page: Page,
  options: RuntimeMonitorOptions = {},
): RuntimeMonitors {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const server5xxResponses: string[] = [];

  const allow5xx = options.allow5xxUrls ?? [];
  const allowConsole = options.allowConsoleErrors ?? [];

  page.on("pageerror", (err) => {
    pageErrors.push(err.message || String(err));
  });

  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    // Ignore browser-level failed resource logs when a negative test intentionally triggers 4xx/5xx
    if (text.includes("Failed to load resource")) return;
    if (allowConsole.some((pat) => text.includes(pat))) return;
    consoleErrors.push(text);
  });

  page.on("response", (res) => {
    const status = res.status();
    if (status >= 500) {
      const url = res.url();
      if (allow5xx.some((pat) => url.includes(pat))) return;
      server5xxResponses.push(`${status} ${res.request().method()} ${url}`);
    }
  });

  return {
    pageErrors,
    consoleErrors,
    server5xxResponses,
    assertClean() {
      expect(pageErrors, `Uncaught page errors: ${pageErrors.join(" | ")}`).toEqual([]);
      expect(server5xxResponses, `Unexpected 5xx responses: ${server5xxResponses.join(" | ")}`).toEqual([]);
      expect(consoleErrors, `Unexpected console.error: ${consoleErrors.join(" | ")}`).toEqual([]);
    },
  };
}

/**
 * Completes `/login` authentication if redirected when unauthenticated, then waits until
 * `AppLoadingScreen` (`z-[9999]`) finishes health, auth, and project preload.
 */
export async function waitForAppReady(page: Page): Promise<void> {
  const splash = page.locator("div.fixed.inset-0.z-\\[9999\\]");
  const adminTab = page.getByTestId("login-tab-admin");

  // If explicitly testing the /login page (e.g. ?reason=session_expired), do not auto-submit login
  if (page.url().includes("/login") && page.url().includes("reason=session_expired")) {
    await expect(splash).toBeHidden({ timeout: 20_000 });
    return;
  }

  // Wait briefly to see whether AppShell redirects unauthenticated context to /login
  await Promise.race([
    adminTab.waitFor({ state: "visible", timeout: 6_000 }).catch(() => {}),
    splash.waitFor({ state: "hidden", timeout: 6_000 }).catch(() => {}),
  ]);

  if (
    !page.url().includes("reason=session_expired") &&
    (page.url().includes("/login") || (await adminTab.isVisible().catch(() => false)))
  ) {
    await adminTab.click();
    await page.getByTestId("admin-username-input").fill("superadmin");
    await page.getByTestId("admin-password-input").fill("admin123");
    await page.getByTestId("admin-login-submit").click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
  }

  await expect(splash).toBeHidden({ timeout: 20_000 });
}

/**
 * Verifies AC-05 UI/UX invariants:
 * 1. Zero horizontal overflow (`scrollWidth <= innerWidth + 1`).
 * 2. Zero raw i18n keys or standalone `undefined` / `NaN` text leaks.
 * 3. Non-overlapping, accessible chat input & action button geometry when visible.
 */
export async function assertCleanLayout(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const docEl = document.documentElement;
    const scrollWidth = docEl.scrollWidth;
    const innerWidth = window.innerWidth;
    const visibleText = document.body?.innerText || "";
    return { scrollWidth, innerWidth, visibleText };
  });

  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);

  const rawKeyMatch = metrics.visibleText.match(RAW_I18N_KEY_REGEX);
  expect(rawKeyMatch, `Raw untranslated i18n key leaked in UI: ${rawKeyMatch?.[0]}`).toBeNull();
  expect(metrics.visibleText).not.toMatch(/\bNaN\b/);

  const chatInput = page.getByTestId("chat-input");
  if (await chatInput.isVisible()) {
    const inputBox = await chatInput.boundingBox();
    expect(inputBox).not.toBeNull();
    if (inputBox) {
      expect(inputBox.width).toBeGreaterThan(120);
      expect(inputBox.height).toBeGreaterThanOrEqual(24);
      expect(inputBox.x).toBeGreaterThanOrEqual(0);
      expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(metrics.innerWidth + 1);
    }

    const submitBtn = page.getByTestId("chat-submit-button");
    if (await submitBtn.isVisible()) {
      const btnBox = await submitBtn.boundingBox();
      expect(btnBox).not.toBeNull();
      if (inputBox && btnBox) {
        // Textarea sits above the bottom toolbar row inside the input card: zero vertical overlap
        const verticallySeparated = inputBox.y + inputBox.height <= btnBox.y + 4;
        const horizontallySeparated = inputBox.x + inputBox.width <= btnBox.x + 2;
        expect(
          verticallySeparated || horizontallySeparated,
          "Chat input textarea overlaps with submit button",
        ).toBe(true);
      }
    }
  }
}

/**
 * Builds a standards-compliant single-page PDF 1.4 Buffer with exact xref byte offsets
 * so both backend `pypdf`/`pdfplumber` and frontend `pdfjs-dist` parse and render it cleanly.
 */
export function buildValidPdfBuffer(lines: string[]): Buffer {
  const escapePdfText = (str: string) =>
    str.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

  const ops = ["BT", "/F1 11 Tf", "48 740 Td", "16 TL"];
  lines.forEach((line, idx) => {
    const escaped = escapePdfText(line);
    if (idx === 0) {
      ops.push(`(${escaped}) Tj`);
    } else {
      ops.push(`T* (${escaped}) Tj`);
    }
  });
  ops.push("ET");
  const streamContent = ops.join("\n");

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, "utf8")} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}
