import { test, expect } from "../fixtures";

/**
 * KariosQA — Visual Regression Test Suite
 *
 * Captures screenshots and compares against baselines to catch
 * unintended visual regressions. Run `playwright test --update-snapshots`
 * to update baselines after intentional design changes.
 */

const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000";

test.describe("Visual Regression @visual", () => {
  test.beforeEach(async ({ page }) => {
    // Disable animations for consistent screenshots
    await page.addStyleTag({
      content: `
        *, *::before, *::after {
          animation-duration: 0s !important;
          animation-delay: 0s !important;
          transition-duration: 0s !important;
          transition-delay: 0s !important;
        }
      `,
    });
  });

  test("full page screenshot — initial load", async ({ page }) => {
    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(1000); // Allow fonts/icons to load
    await expect(page).toHaveScreenshot("initial-load.png", {
      fullPage: false,
      maxDiffPixelRatio: 0.05, // Allow 5% pixel difference
    });
  });

  test("chat input area screenshot", async ({ page }) => {
    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    const chatArea = page.locator(
      '[data-testid="chat-container"], [class*="chat-input"], main'
    ).first();
    if (await chatArea.isVisible()) {
      await expect(chatArea).toHaveScreenshot("chat-input-area.png", {
        maxDiffPixelRatio: 0.05,
      });
    }
  });

  test("sidebar screenshot", async ({ page }) => {
    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    const sidebar = page.locator("aside, nav, [class*='sidebar']").first();
    if (await sidebar.isVisible()) {
      await expect(sidebar).toHaveScreenshot("sidebar.png", {
        maxDiffPixelRatio: 0.05,
      });
    }
  });

  test("mobile viewport screenshot", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot("mobile-375.png", {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });

  test("tablet viewport screenshot", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot("tablet-768.png", {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });

  test("dark mode screenshot", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);
    await expect(page).toHaveScreenshot("dark-mode.png", {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });
});
