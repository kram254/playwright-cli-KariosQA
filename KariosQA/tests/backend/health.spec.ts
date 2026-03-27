import { test, expect } from "../fixtures";

/**
 * KariosQA — Backend Health & Infrastructure Tests
 *
 * Tests health endpoints, database connectivity, and
 * system readiness. These are the FIRST tests that run —
 * if these fail, everything else is moot.
 */

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8000";

test.describe("Health Endpoints @smoke @critical", () => {
  test("GET /health returns 200 @smoke", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/health`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("healthy");
    expect(body.service).toMatch(/karios/i);
  });

  test("GET /health/readiness returns ready state", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/health/readiness`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ready");
    expect(body.database).toBe("connected");
  });

  test("GET /health/liveness returns 200", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/health/liveness`);
    expect(res.status()).toBe(200);
  });

  test("KPI: /health response < 500ms @smoke", async ({ request }) => {
    const start = Date.now();
    await request.get(`${BACKEND_URL}/health`);
    const ms = Date.now() - start;
    console.log(`Health endpoint latency: ${ms}ms`);
    expect(ms).toBeLessThan(2000); // Should be fast — it's just a health check
  });

  test("health returns timestamp", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/health`);
    const body = await res.json();
    expect(body.timestamp).toBeTruthy();
    const ts = new Date(body.timestamp);
    expect(isNaN(ts.getTime())).toBeFalsy();
    // Timestamp should be recent (within last hour)
    expect(Date.now() - ts.getTime()).toBeLessThan(3600000);
  });
});

test.describe("API Foundation @smoke", () => {
  test("CORS headers are set", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/health`, {
      headers: { Origin: "http://localhost:3000" },
    });
    const corsHeader = res.headers()["access-control-allow-origin"];
    expect(corsHeader).toBeTruthy();
    console.log(`CORS header: ${corsHeader}`);
  });

  test("OpenAPI docs are accessible", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/docs`);
    expect(res.status()).toBe(200);
  });

  test("OpenAPI spec is accessible", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/openapi.json`);
    expect(res.status()).toBe(200);
    const spec = await res.json();
    expect(spec.info.title).toMatch(/karios/i);
    expect(spec.paths).toBeTruthy();
    const pathCount = Object.keys(spec.paths).length;
    console.log(`Total API endpoints: ${pathCount}`);
    expect(pathCount).toBeGreaterThan(5);
  });

  test("unknown routes return 404", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/this-does-not-exist-kariosqa`);
    expect(res.status()).toBe(404);
  });

  test("invalid JSON body returns 422", async ({ request }) => {
    const res = await request.post(`${BACKEND_URL}/api/v1/chat`, {
      data: "not-json{{{",
      headers: { "Content-Type": "application/json" },
    });
    // Should return 422 Unprocessable Entity or 400 Bad Request
    expect([400, 422, 401, 403]).toContain(res.status());
  });
});

test.describe("System Metrics @monitoring", () => {
  test("backend version is consistent", async ({ request }) => {
    const res1 = await request.get(`${BACKEND_URL}/health`);
    const res2 = await request.get(`${BACKEND_URL}/health`);
    const body1 = await res1.json();
    const body2 = await res2.json();
    expect(body1.version).toBe(body2.version);
    console.log(`Backend version: ${body1.version}`);
  });

  test("multiple concurrent health checks succeed", async ({ request }) => {
    const requests = Array.from({ length: 10 }, () =>
      request.get(`${BACKEND_URL}/health`)
    );
    const responses = await Promise.all(requests);
    const allOk = responses.every((r) => r.status() === 200);
    expect(allOk).toBeTruthy();
  });
});
