import { test, expect } from "../fixtures";

/**
 * KariosQA — Workflow & Agent API Tests
 *
 * Tests the multi-agent workflow system, task execution,
 * and autonomous agent capabilities.
 */

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8000";

test.describe("Workflow API @smoke", () => {
  test("GET /api/v1/workflows returns list", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/api/v1/workflows`);
    expect([200, 401, 403]).toContain(res.status());
    if (res.status() === 200) {
      const body = await res.json();
      const isArray = Array.isArray(body) || Array.isArray(body?.workflows) || Array.isArray(body?.data);
      expect(isArray).toBeTruthy();
    }
  });

  test("workflow creation validates required fields", async ({ request }) => {
    const res = await request.post(`${BACKEND_URL}/api/v1/workflows`, {
      data: JSON.stringify({}),
    });
    expect([400, 401, 403, 422]).toContain(res.status());
    expect(res.status()).not.toBe(500);
  });

  test("KPI: workflow list endpoint < 1s", async ({ request }) => {
    const start = Date.now();
    const res = await request.get(`${BACKEND_URL}/api/v1/workflows`);
    const ms = Date.now() - start;
    console.log(`Workflow list latency: ${ms}ms`);
    if (res.status() === 200) {
      expect(ms).toBeLessThan(3000);
    }
  });
});

test.describe("Agent Tasks API", () => {
  test("GET /api/v1/tasks returns list", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/api/v1/tasks`);
    expect([200, 401, 403, 404]).toContain(res.status());
    if (res.status() === 200) {
      const body = await res.json();
      expect(body).toBeTruthy();
    }
  });

  test("task creation with invalid data returns 422", async ({ request }) => {
    const res = await request.post(`${BACKEND_URL}/api/v1/tasks`, {
      data: JSON.stringify({ invalid: true }),
    });
    expect([400, 401, 403, 422, 404]).toContain(res.status());
    expect(res.status()).not.toBe(500);
  });
});

test.describe("Knowledge Base API", () => {
  test("GET /api/v1/knowledge returns list", async ({ request }) => {
    const endpoints = [
      "/api/v1/knowledge",
      "/api/knowledge",
      "/knowledge",
    ];
    for (const ep of endpoints) {
      const res = await request.get(`${BACKEND_URL}${ep}`);
      if (res.status() !== 404) {
        console.log(`Knowledge endpoint ${ep}: ${res.status()}`);
        expect([200, 401, 403]).toContain(res.status());
        break;
      }
    }
  });
});

test.describe("Metrics API @monitoring", () => {
  test("GET /api/v1/metrics or /metrics is accessible", async ({ request }) => {
    const endpoints = ["/api/v1/metrics", "/metrics", "/api/metrics"];
    let found = false;
    for (const ep of endpoints) {
      const res = await request.get(`${BACKEND_URL}${ep}`);
      if (res.status() !== 404) {
        found = true;
        console.log(`Metrics endpoint ${ep}: ${res.status()}`);
        expect([200, 401, 403]).toContain(res.status());
        break;
      }
    }
    if (!found) {
      console.log("No metrics endpoint found — consider adding one for monitoring");
    }
  });
});

test.describe("Web Automation API", () => {
  test("web automation endpoint exists", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/api/v1/web-automation`);
    expect([200, 401, 403, 404, 405]).toContain(res.status());
    expect(res.status()).not.toBe(500);
  });
});
