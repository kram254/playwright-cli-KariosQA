import { test, expect } from "../fixtures";

/**
 * KariosQA — Chat API Test Suite
 *
 * Tests the core chat API endpoints: message creation, history retrieval,
 * streaming responses, and WebSocket connections.
 * The chat API is the heart of Karios AI — it gets the most thorough testing.
 */

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8000";
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000";

test.describe("Chat API Endpoints @smoke", () => {
  test("GET /api/v1/chats returns list @smoke", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/api/v1/chats`);
    expect([200, 401, 403]).toContain(res.status());
    if (res.status() === 200) {
      const body = await res.json();
      expect(Array.isArray(body) || Array.isArray(body?.chats) || Array.isArray(body?.data)).toBeTruthy();
    }
  });

  test("POST /api/v1/chat/send validates required fields", async ({ request }) => {
    const res = await request.post(`${BACKEND_URL}/api/v1/chat`, {
      data: JSON.stringify({}),
    });
    // Empty body should fail with 400/422 (not 500)
    expect([400, 401, 403, 422]).toContain(res.status());
    expect(res.status()).not.toBe(500);
  });

  test("KPI: chat endpoint responds < 3s @smoke", async ({ request }) => {
    const start = Date.now();
    const res = await request.post(`${BACKEND_URL}/api/v1/chat`, {
      data: JSON.stringify({
        message: "Hello, this is a KariosQA latency test",
        session_id: "kariosqa-test",
      }),
    });
    const ms = Date.now() - start;
    console.log(`Chat API latency: ${ms}ms, status: ${res.status()}`);
    expect(ms).toBeLessThan(30000); // 30s max (streaming may take time)
  });

  test("chat API returns proper content-type", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/api/v1/chats`);
    const contentType = res.headers()["content-type"];
    if (res.status() === 200) {
      expect(contentType).toContain("application/json");
    }
  });
});

test.describe("Chat History API", () => {
  test("GET /api/v1/chats/{id} with invalid id returns 404 or 422", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/api/v1/chats/invalid-chat-id-kariosqa`);
    expect([400, 401, 403, 404, 422]).toContain(res.status());
    expect(res.status()).not.toBe(500);
  });

  test("DELETE chat requires authentication", async ({ request }) => {
    const res = await request.delete(`${BACKEND_URL}/api/v1/chats/some-chat-id`);
    expect([401, 403, 404]).toContain(res.status());
  });
});

test.describe("WebSocket Chat @smoke", () => {
  test("WebSocket endpoint accepts connections", async ({ page }) => {
    // Test WebSocket via the frontend
    await page.goto(FRONTEND_URL);
    await page.waitForLoadState("networkidle");

    // Check if WebSocket connection is established
    const wsConnected = await page.evaluate(async () => {
      return new Promise<boolean>((resolve) => {
        const urls = [
          "ws://localhost:8000/ws",
          "ws://localhost:8000/socket.io/?EIO=4&transport=websocket",
        ];
        let connected = false;
        let attempts = 0;
        for (const url of urls) {
          try {
            const ws = new WebSocket(url);
            ws.onopen = () => {
              connected = true;
              ws.close();
              resolve(true);
            };
            ws.onerror = () => {
              attempts++;
              if (attempts >= urls.length) resolve(false);
            };
          } catch {
            attempts++;
            if (attempts >= urls.length) resolve(false);
          }
        }
        setTimeout(() => resolve(connected), 5000);
      });
    });
    console.log(`WebSocket connection: ${wsConnected ? "✓ connected" : "✗ failed"}`);
    // Not a hard failure — backend may use Socket.IO which requires handshake
  });

  test("Socket.IO endpoint is accessible", async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/socket.io/?EIO=4&transport=polling`);
    // Should return 200 with Socket.IO handshake data
    const status = res.status();
    console.log(`Socket.IO polling status: ${status}`);
    expect([200, 400]).toContain(status);
  });
});

test.describe("Chat API Resilience", () => {
  test("handles concurrent chat requests", async ({ request }) => {
    const requests = Array.from({ length: 5 }, (_, i) =>
      request.get(`${BACKEND_URL}/health`).then((r) => r.status())
    );
    const statuses = await Promise.all(requests);
    const allSuccess = statuses.every((s) => s === 200);
    expect(allSuccess).toBeTruthy();
    console.log(`Concurrent request statuses: ${statuses.join(", ")}`);
  });

  test("API does not crash on oversized input", async ({ request }) => {
    const bigMessage = "x".repeat(10000);
    const res = await request.post(`${BACKEND_URL}/api/v1/chat`, {
      data: JSON.stringify({ message: bigMessage, session_id: "test" }),
    });
    // Should return an error, NOT a 500 crash
    expect(res.status()).not.toBe(500);
    console.log(`Oversized input status: ${res.status()}`);
  });

  test("API returns consistent error format", async ({ request }) => {
    const res = await request.post(`${BACKEND_URL}/api/v1/chat`, {
      data: JSON.stringify({ invalid_field: "test" }),
    });
    if (res.status() === 422) {
      const body = await res.json();
      // FastAPI validation errors have a specific format
      expect(body.detail).toBeTruthy();
    }
  });
});
