import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : 4,
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
    ["json", { outputFile: "test-results/results.json" }],
    ["junit", { outputFile: "test-results/junit.xml" }],
  ],
  use: {
    baseURL: process.env.BASE_URL || "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "on-first-retry",
    actionTimeout: 15000,
    navigationTimeout: 30000,
  },
  outputDir: "test-results/",

  projects: [
    // ─── Frontend UI Tests ──────────────────────────────────────────────────
    {
      name: "chromium-frontend",
      testDir: "./tests/frontend",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
        baseURL: process.env.FRONTEND_URL || "http://localhost:3000",
      },
    },
    {
      name: "firefox-frontend",
      testDir: "./tests/frontend",
      use: {
        ...devices["Desktop Firefox"],
        baseURL: process.env.FRONTEND_URL || "http://localhost:3000",
      },
    },
    {
      name: "mobile-frontend",
      testDir: "./tests/frontend",
      use: {
        ...devices["iPhone 14"],
        baseURL: process.env.FRONTEND_URL || "http://localhost:3000",
      },
    },

    // ─── Backend API Tests ──────────────────────────────────────────────────
    {
      name: "backend-api",
      testDir: "./tests/backend",
      use: {
        baseURL: process.env.BACKEND_URL || "http://localhost:8000",
        extraHTTPHeaders: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
      },
    },

    // ─── Performance Tests ──────────────────────────────────────────────────
    {
      name: "performance",
      testDir: "./tests/performance",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: process.env.FRONTEND_URL || "http://localhost:3000",
        launchOptions: {
          args: ["--enable-precise-memory-info"],
        },
      },
    },

    // ─── Visual Regression ──────────────────────────────────────────────────
    {
      name: "visual-regression",
      testDir: "./tests/visual",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: process.env.FRONTEND_URL || "http://localhost:3000",
      },
      snapshotPathTemplate: "tests/visual/snapshots/{testFilePath}/{arg}{ext}",
    },
  ],
});
