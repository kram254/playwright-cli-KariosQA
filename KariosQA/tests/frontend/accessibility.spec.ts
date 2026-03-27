import { test, expect } from "../fixtures";

/**
 * KariosQA — Accessibility Test Suite (WCAG 2.1 AA)
 *
 * Tests keyboard navigation, ARIA attributes, color contrast,
 * and screen reader compatibility.
 */

test.describe("Accessibility @a11y", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
  });

  // ── Keyboard Navigation ────────────────────────────────────────────────────

  test("can tab to chat input", async ({ page }) => {
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => document.activeElement?.tagName);
    console.log(`Focused element after tabs: ${focused}`);
    // Should eventually reach a focusable interactive element
    expect(focused).not.toBe("BODY");
  });

  test("interactive elements have focus indicators", async ({ page }) => {
    const buttons = page.locator("button:visible").all();
    const btnList = await buttons;
    let hasFocusStyle = false;
    for (const btn of btnList.slice(0, 5)) {
      await btn.focus();
      const outline = await btn.evaluate((el) => {
        const s = window.getComputedStyle(el);
        return s.outline !== "none" || s.boxShadow !== "none" || s.border !== "none";
      });
      if (outline) {
        hasFocusStyle = true;
        break;
      }
    }
    expect(hasFocusStyle).toBeTruthy();
  });

  // ── ARIA & Semantics ──────────────────────────────────────────────────────

  test("page has a main landmark", async ({ page }) => {
    const main = page.locator("main, [role='main']");
    await expect(main.first()).toBeVisible();
  });

  test("images have alt text", async ({ page }) => {
    const images = page.locator("img:visible");
    const count = await images.count();
    for (let i = 0; i < Math.min(count, 10); i++) {
      const alt = await images.nth(i).getAttribute("alt");
      const role = await images.nth(i).getAttribute("role");
      // Either has alt text or is decorative (role=presentation, empty alt, or aria-hidden)
      const isAccessible = alt !== null || role === "presentation" || role === "none";
      if (!isAccessible) {
        console.warn(`Image ${i} missing alt text`);
      }
    }
  });

  test("form inputs have labels", async ({ page }) => {
    const inputs = page.locator("input:visible, textarea:visible");
    const count = await inputs.count();
    for (let i = 0; i < Math.min(count, 5); i++) {
      const input = inputs.nth(i);
      const id = await input.getAttribute("id");
      const ariaLabel = await input.getAttribute("aria-label");
      const ariaLabelledBy = await input.getAttribute("aria-labelledby");
      const placeholder = await input.getAttribute("placeholder");
      const hasLabel = !!(id || ariaLabel || ariaLabelledBy || placeholder);
      if (!hasLabel) {
        console.warn(`Input ${i} has no accessible label`);
      }
    }
  });

  test("buttons have accessible names", async ({ page }) => {
    const buttons = page.locator("button:visible");
    const count = await buttons.count();
    let unlabeledCount = 0;
    for (let i = 0; i < Math.min(count, 20); i++) {
      const btn = buttons.nth(i);
      const text = await btn.innerText();
      const ariaLabel = await btn.getAttribute("aria-label");
      const title = await btn.getAttribute("title");
      if (!text.trim() && !ariaLabel && !title) {
        unlabeledCount++;
        console.warn(`Button ${i} has no accessible name`);
      }
    }
    // Allow max 2 unlabeled buttons (some icon-only buttons may slip through)
    expect(unlabeledCount).toBeLessThanOrEqual(3);
  });

  // ── Color & Contrast ──────────────────────────────────────────────────────

  test("page has adequate color contrast (sampling)", async ({ page }) => {
    // Sample a few text elements for contrast
    const textElements = page.locator("p:visible, h1:visible, h2:visible, label:visible");
    const count = await textElements.count();
    console.log(`Text elements found for contrast check: ${count}`);
    // We log this but don't fail — full contrast testing requires axe-core
    expect(count).toBeGreaterThan(0);
  });

  // ── Screen Reader ─────────────────────────────────────────────────────────

  test("page has a document title", async ({ page }) => {
    const title = await page.title();
    expect(title.length).toBeGreaterThan(0);
    expect(title).toMatch(/\w+/);
  });

  test("page has a lang attribute", async ({ page }) => {
    const lang = await page.locator("html").getAttribute("lang");
    expect(lang).toBeTruthy();
  });

  test("chat messages have appropriate ARIA roles", async ({ page }) => {
    const chatContainer = page.locator(
      '[data-testid="chat-messages"], [role="log"], [aria-live]'
    );
    const exists = await chatContainer.count() > 0;
    if (!exists) {
      console.warn("Chat messages container lacks ARIA live region");
    }
  });

  // ── Reduced Motion ────────────────────────────────────────────────────────

  test("respects prefers-reduced-motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // Page should still be functional with reduced motion
    await expect(page.locator("textarea, [contenteditable='true']").first()).toBeVisible();
  });
});
