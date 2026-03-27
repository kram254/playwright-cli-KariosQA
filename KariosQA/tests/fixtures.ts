import { test as base, expect, Page, APIRequestContext } from "@playwright/test";

// ─── KariosQA Test Fixtures ─────────────────────────────────────────────────
// Shared utilities and page objects for all test suites

export interface KariosFixtures {
  authenticatedPage: Page;
  apiContext: APIRequestContext;
}

export const test = base.extend<KariosFixtures>({
  // Pre-authenticated browser page
  authenticatedPage: async ({ page }, use) => {
    // Navigate and wait for app to fully load
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // If there's a login wall, handle it
    const loginForm = page.locator('[data-testid="login-form"], form[action*="login"]');
    if (await loginForm.isVisible({ timeout: 2000 }).catch(() => false)) {
      await page.fill('[name="email"], [type="email"]', process.env.TEST_EMAIL || "test@karios.ai");
      await page.fill('[name="password"], [type="password"]', process.env.TEST_PASSWORD || "testpass123");
      await page.click('[type="submit"]');
      await page.waitForLoadState("networkidle");
    }
    await use(page);
  },

  // Direct API context for backend tests
  apiContext: async ({ playwright }, use) => {
    const ctx = await playwright.request.newContext({
      baseURL: process.env.BACKEND_URL || "http://localhost:8000",
      extraHTTPHeaders: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${process.env.TEST_API_TOKEN || ""}`,
      },
    });
    await use(ctx);
    await ctx.dispose();
  },
});

export { expect };

// ─── Helpers ────────────────────────────────────────────────────────────────

export async function waitForChatResponse(page: Page, timeout = 30000): Promise<string> {
  // Wait for the bot to start and finish responding
  await page.waitForSelector('[data-testid="message-bot"], .bot-message, [role="row"]:last-child', {
    timeout,
  });
  // Wait for any loading indicators to clear
  await page.waitForFunction(
    () => !document.querySelector('.loading-indicator, [aria-label="Loading"], .animate-pulse'),
    { timeout }
  );
  const lastMessage = page.locator('[data-testid="message-bot"], .bot-message').last();
  return await lastMessage.innerText().catch(() => "");
}

export async function measureTiming(fn: () => Promise<void>): Promise<number> {
  const start = Date.now();
  await fn();
  return Date.now() - start;
}

export function assertWithinThreshold(value: number, threshold: number, label: string) {
  if (value > threshold) {
    throw new Error(`KPI BREACH: ${label} = ${value}ms (threshold: ${threshold}ms)`);
  }
}
