// KariosQA Dashboard API Service

const QA_SERVER = import.meta.env.VITE_QA_SERVER || "http://localhost:7474";

export interface RunStats {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  duration_ms: number;
  pass_rate?: number;
}

export interface TestRun {
  run_id: string;
  started_at: string;
  finished_at?: string;
  status: "running" | "completed" | "error";
  total_tests: number;
  passed: number;
  failed: number;
  skipped: number;
  duration_ms: number;
  triggered_by: string;
  metadata?: Record<string, unknown>;
}

export interface TestResult {
  id: number;
  run_id: string;
  suite: string;
  test_name: string;
  status: "passed" | "failed" | "skipped";
  duration_ms: number;
  error_message?: string;
  error_stack?: string;
  retries: number;
  project: string;
  created_at: string;
}

export interface KpiSnapshot {
  kpi_name: string;
  value: number;
  unit: string;
  threshold?: number;
  status: "pass" | "fail";
  captured_at: string;
}

export interface AiInsight {
  id: number;
  run_id: string;
  test_name?: string;
  insight_type: string;
  content: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  created_at: string;
}

export interface RunDetail extends TestRun {
  results: TestResult[];
  kpis: KpiSnapshot[];
  insights: AiInsight[];
}

export interface SummaryStats {
  total_runs: number;
  last_run?: TestRun;
  avg_pass_rate: number;
}

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${QA_SERVER}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) {
    throw new Error(`KariosQA API error: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

export const qaApi = {
  getStats: () => apiFetch<SummaryStats>("/api/stats"),
  getRuns: (limit = 20) => apiFetch<TestRun[]>(`/api/runs?limit=${limit}`),
  getRun: (runId: string) => apiFetch<RunDetail>(`/api/runs/${runId}`),
  getKpiDashboard: () => apiFetch<{ stats: SummaryStats; trends: Record<string, unknown[]> }>("/api/kpis"),
  getPassRateTrend: (days = 30) => apiFetch<unknown[]>(`/api/trends/pass-rate?days=${days}`),
  getKpiTrend: (name: string, days = 30) => apiFetch<unknown[]>(`/api/trends/kpi/${name}?days=${days}`),
  triggerRun: (payload: {
    suite?: string;
    grep?: string;
    headed?: boolean;
    project?: string;
  }) =>
    apiFetch<{ status: string; message: string }>("/api/run", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  analyzeRun: (runId: string) => apiFetch<unknown>(`/api/analyze/${runId}`, { method: "POST" }),
  chat: (message: string, runId?: string) =>
    apiFetch<{ response: string }>("/api/chat", {
      method: "POST",
      body: JSON.stringify({ message, run_id: runId }),
    }),
};

// ─── WebSocket Client ────────────────────────────────────────────────────────

export type WsEvent =
  | { event: "connected"; stats: SummaryStats; recent_runs: TestRun[] }
  | { event: "run_started"; run_id: string; suite: string }
  | { event: "test_output"; run_id: string; line: string }
  | { event: "test_passed"; run_id: string; line: string }
  | { event: "test_failed"; run_id: string; line: string }
  | { event: "run_completed"; run_id: string; total: number; passed: number; failed: number }
  | { event: "run_error"; run_id: string; error: string }
  | { event: "ai_insights_ready"; run_id: string; summary: unknown }
  | { event: "heartbeat"; time: string }
  | { event: "pong"; time: string };

export function createWsConnection(
  onMessage: (event: WsEvent) => void,
  onStatusChange?: (status: "connected" | "disconnected" | "reconnecting") => void
): () => void {
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectDelay = 1000;
  let stopped = false;

  function connect() {
    if (stopped) return;
    try {
      ws = new WebSocket(`${QA_SERVER.replace("http", "ws")}/ws`);

      ws.onopen = () => {
        reconnectDelay = 1000;
        onStatusChange?.("connected");
      };

      ws.onmessage = (e) => {
        try {
          onMessage(JSON.parse(e.data));
        } catch {
          // ignore parse errors
        }
      };

      ws.onclose = () => {
        if (!stopped) {
          onStatusChange?.("reconnecting");
          reconnectTimer = setTimeout(() => {
            reconnectDelay = Math.min(reconnectDelay * 1.5, 10000);
            connect();
          }, reconnectDelay);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    } catch {
      onStatusChange?.("disconnected");
    }
  }

  // Heartbeat
  const heartbeatInterval = setInterval(() => {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "ping" }));
    }
  }, 25000);

  connect();

  return () => {
    stopped = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    clearInterval(heartbeatInterval);
    ws?.close();
  };
}
