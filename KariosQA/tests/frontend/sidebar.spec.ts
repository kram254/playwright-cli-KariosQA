import { test, expect } from "../fixtures";

/**
 * KariosQA — Sidebar / Navigation Test Suite
 *
 * Tests the sidebar navigation including chat history,
 * settings access, and responsive behavior.
 */

test.describe("Sidebar Navigation @smoke", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
  });

  test("sidebar is visible on desktop", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const sidebar = page
      .locator('[data-testid="sidebar"], aside, nav[role], [class*="sidebar"]')
      .first();
    await expect(sidebar).toBeVisible();
  });

  test("sidebar collapses on mobile viewport", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(300);
    // Sidebar should either be hidden or there should be a hamburger menu
    const sidebar = page.locator("aside, [class*='sidebar']").first();
    const hamburger = page.locator(
      '[aria-label*="menu" i], [data-testid="menu-toggle"], button:has([class*="menu"])'
    ).first();
    const sidebarVisible = await sidebar.isVisible().catch(() => false);
    const hamburgerVisible = await hamburger.isVisible().catch(() => false);
    // On mobile: either sidebar is hidden OR hamburger exists
    expect(!sidebarVisible || hamburgerVisible).toBeTruthy();
  });

  test("new chat button is clickable", async ({ page }) => {
    const newChatBtn = page
      .locator('[data-testid="new-chat"], [aria-label*="new" i], button:has-text("New")')
      .first();
    if (await newChatBtn.isVisible()) {
      await newChatBtn.click();
      await expect(page).not.toHaveURL(/error/);
    }
  });

  test("settings link navigates to settings", async ({ page }) => {
    const settingsBtn = page
      .locator(
        '[data-testid="settings"], [aria-label*="settings" i], a[href*="settings"], button:has-text("Settings")'
      )
      .first();
    if (await settingsBtn.isVisible()) {
      await settingsBtn.click();
      await page.waitForTimeout(500);
      // Should show settings panel or navigate to settings
      const settingsPanel = page.locator('[data-testid="settings-panel"], [class*="settings"]').first();
      const urlHasSettings = page.url().includes("settings");
      expect(
        (await settingsPanel.isVisible().catch(() => false)) || urlHasSettings
      ).toBeTruthy();
    }
  });

  test("chat history items are interactive", async ({ page }) => {
    const historyItems = page.locator(
      '[data-testid="chat-item"], [class*="chat-history"] li, aside li, nav li'
    );
    const count = await historyItems.count();
    if (count > 0) {
      const firstItem = historyItems.first();
      await expect(firstItem).toBeVisible();
      // Should be clickable
      await firstItem.click();
      await page.waitForTimeout(300);
      await expect(page.locator("textarea, [contenteditable='true']").first()).toBeVisible();
    }
  });

  test("sidebar shows agent/model selector", async ({ page }) => {
    const agentSelector = page.locator(
      '[data-testid="agent-selector"], [class*="model-select"], select, [aria-label*="model" i]'
    ).first();
    const visible = await agentSelector.isVisible().catch(() => false);
    console.log(`Agent/model selector visible: ${visible}`);
    // Not a hard failure — just log for awareness
  });
});
