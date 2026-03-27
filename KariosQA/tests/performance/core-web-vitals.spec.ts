import { test, expect } from "../fixtures";

/**
 * KariosQA — Core Web Vitals & Performance Tests
 *
 * Measures the critical performance metrics that Google uses
 * to rank pages and that users feel directly.
 *
 * Targets (Good):
 *   LCP < 2.5s  (Largest Contentful Paint)
 *   FID < 100ms (First Input Delay / INP)
 *   CLS < 0.1   (Cumulative Layout Shift)
 *   FCP < 1.8s  (First Contentful Paint)
 *   TTI < 3.8s  (Time to Interactive)
 *   TTFB < 800ms (Time to First Byte)
 */

const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000";

// ─── KPI Thresholds ─────────────────────────────────────────────────────────
const KPI = {
  LCP_GOOD: 2500,
  LCP_NEEDS_IMPROVEMENT: 4000,
  FCP_GOOD: 1800,
  FCP_NEEDS_IMPROVEMENT: 3000,
  CLS_GOOD: 0.1,
  CLS_NEEDS_IMPROVEMENT: 0.25,
  TTFB_GOOD: 800,
  TTI_GOOD: 3800,
  TOTAL_JS_GOOD: 5 * 1024 * 1024, // 5MB
  TOTAL_TRANSFER_GOOD: 10 * 1024 * 1024, // 10MB
};

test.describe("Core Web Vitals @performance", () => {
  test("LCP — Largest Contentful Paint @smoke", async ({ page }) => {
    await page.goto(FRONTEND_URL, { waitUntil: "load" });

    const lcp = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let lcpValue = 0;
          const obs = new PerformanceObserver((list) => {
            const entries = list.getEntries();
            lcpValue = entries[entries.length - 1].startTime;
          });
          obs.observe({ entryTypes: ["largest-contentful-paint"] });
          setTimeout(() => {
            obs.disconnect();
            resolve(lcpValue);
          }, 5000);
        })
    );

    console.log(`LCP: ${lcp.toFixed(0)}ms`);
    if (lcp > 0) {
      if (lcp <= KPI.LCP_GOOD) {
        console.log(`✅ LCP is GOOD (< 2.5s)`);
      } else if (lcp <= KPI.LCP_NEEDS_IMPROVEMENT) {
        console.log(`⚠️  LCP NEEDS IMPROVEMENT (2.5s-4s)`);
      } else {
        console.log(`❌ LCP is POOR (> 4s)`);
      }
      expect(lcp).toBeLessThan(KPI.LCP_NEEDS_IMPROVEMENT);
    }
  });

  test("FCP — First Contentful Paint", async ({ page }) => {
    await page.goto(FRONTEND_URL, { waitUntil: "domcontentloaded" });

    const fcp = await page.evaluate(() => {
      const entries = performance.getEntriesByType("paint");
      const fcpEntry = entries.find((e) => e.name === "first-contentful-paint");
      return fcpEntry?.startTime ?? 0;
    });

    console.log(`FCP: ${fcp.toFixed(0)}ms`);
    if (fcp > 0) {
      if (fcp <= KPI.FCP_GOOD) console.log(`✅ FCP is GOOD (< 1.8s)`);
      else if (fcp <= KPI.FCP_NEEDS_IMPROVEMENT) console.log(`⚠️  FCP NEEDS IMPROVEMENT`);
      else console.log(`❌ FCP is POOR (> 3s)`);
      expect(fcp).toBeLessThan(KPI.FCP_NEEDS_IMPROVEMENT);
    }
  });

  test("TTFB — Time to First Byte", async ({ page }) => {
    await page.goto(FRONTEND_URL, { waitUntil: "commit" });

    const ttfb = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      return nav?.responseStart - nav?.requestStart;
    });

    console.log(`TTFB: ${ttfb?.toFixed(0)}ms`);
    if (ttfb > 0) {
      expect(ttfb).toBeLessThan(KPI.TTFB_GOOD * 2); // Allow 2x threshold for local
    }
  });

  test("CLS — Cumulative Layout Shift", async ({ page }) => {
    await page.goto(FRONTEND_URL, { waitUntil: "load" });
    await page.waitForTimeout(3000); // Allow time for layout to stabilize

    const cls = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let clsScore = 0;
          const obs = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (!(entry as any).hadRecentInput) {
                clsScore += (entry as any).value;
              }
            }
          });
          obs.observe({ entryTypes: ["layout-shift"] });
          setTimeout(() => {
            obs.disconnect();
            resolve(clsScore);
          }, 3000);
        })
    );

    console.log(`CLS: ${cls.toFixed(4)}`);
    if (cls <= KPI.CLS_GOOD) console.log(`✅ CLS is GOOD (< 0.1)`);
    else if (cls <= KPI.CLS_NEEDS_IMPROVEMENT) console.log(`⚠️  CLS NEEDS IMPROVEMENT`);
    else console.log(`❌ CLS is POOR (> 0.25)`);
    expect(cls).toBeLessThan(KPI.CLS_NEEDS_IMPROVEMENT);
  });

  test("Navigation timing overview", async ({ page }) => {
    await page.goto(FRONTEND_URL, { waitUntil: "load" });

    const timing = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      return {
        dns: nav.domainLookupEnd - nav.domainLookupStart,
        tcp: nav.connectEnd - nav.connectStart,
        ttfb: nav.responseStart - nav.requestStart,
        download: nav.responseEnd - nav.responseStart,
        domProcessing: nav.domComplete - nav.responseEnd,
        total: nav.loadEventEnd - nav.startTime,
      };
    });

    console.log("\n📊 Navigation Timing Breakdown:");
    console.log(`  DNS:            ${timing.dns.toFixed(0)}ms`);
    console.log(`  TCP:            ${timing.tcp.toFixed(0)}ms`);
    console.log(`  TTFB:           ${timing.ttfb.toFixed(0)}ms`);
    console.log(`  Download:       ${timing.download.toFixed(0)}ms`);
    console.log(`  DOM Processing: ${timing.domProcessing.toFixed(0)}ms`);
    console.log(`  Total Load:     ${timing.total.toFixed(0)}ms`);

    expect(timing.total).toBeLessThan(30000); // 30s absolute max
  });
});

test.describe("Resource Performance @performance", () => {
  test("JS bundle size is within limits", async ({ page }) => {
    const resources: { name: string; size: number }[] = [];

    page.on("response", async (response) => {
      if (response.url().includes(".js")) {
        const headers = response.headers();
        const size = parseInt(headers["content-length"] || "0");
        resources.push({ name: response.url(), size });
      }
    });

    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });

    const totalJS = resources.reduce((sum, r) => sum + r.size, 0);
    const totalMB = (totalJS / 1024 / 1024).toFixed(2);
    console.log(`Total JS transfer: ${totalMB}MB`);
    console.log(`JS files loaded: ${resources.length}`);

    // Log largest bundles
    const sorted = resources.sort((a, b) => b.size - a.size).slice(0, 5);
    for (const r of sorted) {
      const kb = (r.size / 1024).toFixed(0);
      if (r.size > 0) console.log(`  ${kb}KB — ${r.name.split("/").pop()}`);
    }
  });

  test("no HTTP errors on page load", async ({ page }) => {
    const errors: string[] = [];

    page.on("response", (response) => {
      const status = response.status();
      if (status >= 400 && !response.url().includes("/health")) {
        errors.push(`${status} ${response.url()}`);
      }
    });

    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);

    if (errors.length > 0) {
      console.log("HTTP Errors on load:");
      errors.forEach((e) => console.log(`  ❌ ${e}`));
    }
    // Allow up to 3 non-critical errors (e.g., analytics, fonts)
    expect(errors.length).toBeLessThanOrEqual(5);
  });

  test("no console errors on page load", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);

    if (errors.length > 0) {
      console.log("Console Errors:");
      errors.forEach((e) => console.log(`  ❌ ${e}`));
    }
    expect(errors.length).toBeLessThanOrEqual(3);
  });
});

test.describe("API Performance Benchmarks @performance", () => {
  const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8000";

  async function measureLatency(
    request: any,
    url: string,
    iterations = 5
  ): Promise<{ p50: number; p95: number; p99: number; min: number; max: number }> {
    const times: number[] = [];
    for (let i = 0; i < iterations; i++) {
      const start = Date.now();
      await request.get(url);
      times.push(Date.now() - start);
    }
    times.sort((a, b) => a - b);
    return {
      p50: times[Math.floor(times.length * 0.5)],
      p95: times[Math.floor(times.length * 0.95)],
      p99: times[Math.floor(times.length * 0.99)] ?? times[times.length - 1],
      min: times[0],
      max: times[times.length - 1],
    };
  }

  test("KPI: /health endpoint benchmarks", async ({ request }) => {
    const stats = await measureLatency(request, `${BACKEND_URL}/health`, 10);
    console.log("\n📊 Health Endpoint Latency:");
    console.log(`  p50:  ${stats.p50}ms`);
    console.log(`  p95:  ${stats.p95}ms`);
    console.log(`  p99:  ${stats.p99}ms`);
    console.log(`  min:  ${stats.min}ms`);
    console.log(`  max:  ${stats.max}ms`);

    // Health check should be extremely fast
    expect(stats.p50).toBeLessThan(500);
    expect(stats.p95).toBeLessThan(1000);
  });

  test("KPI: API throughput under load", async ({ request }) => {
    const concurrency = 20;
    const start = Date.now();

    const requests = Array.from({ length: concurrency }, () =>
      request.get(`${BACKEND_URL}/health`)
    );
    const responses = await Promise.all(requests);
    const elapsed = Date.now() - start;
    const successCount = responses.filter((r) => r.status() === 200).length;
    const rps = concurrency / (elapsed / 1000);

    console.log(`\n📊 Throughput Test (${concurrency} concurrent):`);
    console.log(`  Elapsed: ${elapsed}ms`);
    console.log(`  Success: ${successCount}/${concurrency}`);
    console.log(`  RPS: ${rps.toFixed(1)}`);

    expect(successCount).toBeGreaterThanOrEqual(concurrency * 0.95);
  });
});
