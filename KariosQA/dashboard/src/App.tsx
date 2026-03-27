import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Activity, Play, BarChart3, Zap, Eye, MessageSquare,
  CheckCircle, XCircle, Clock, AlertTriangle, ChevronDown,
  RefreshCw, Terminal, Brain, TrendingUp, Shield
} from "lucide-react";
import {
  LineChart, Line, AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell
} from "recharts";
import { motion, AnimatePresence } from "framer-motion";
import { formatDistanceToNow, format } from "date-fns";
import { qaApi, createWsConnection, TestRun, TestResult, RunDetail, WsEvent, SummaryStats } from "./services/qa-api";

// ─── Types ───────────────────────────────────────────────────────────────────

type Tab = "overview" | "runner" | "results" | "kpis" | "insights";

interface LiveLog {
  time: string;
  text: string;
  type: "output" | "pass" | "fail" | "system";
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function passRate(run: TestRun | null | undefined): number {
  if (!run || !run.total_tests) return 0;
  return Math.round((run.passed / run.total_tests) * 100);
}

function statusColor(status: string): string {
  if (status === "passed" || status === "completed" || status === "healthy") return "#22c55e";
  if (status === "failed" || status === "error" || status === "critical") return "#ef4444";
  if (status === "skipped" || status === "degraded") return "#eab308";
  return "#6366f1";
}

function statusBg(status: string): string {
  if (status === "passed" || status === "completed") return "bg-green-500/10 text-green-400 border-green-500/30";
  if (status === "failed" || status === "error") return "bg-red-500/10 text-red-400 border-red-500/30";
  if (status === "skipped") return "bg-yellow-500/10 text-yellow-400 border-yellow-500/30";
  if (status === "running") return "bg-blue-500/10 text-blue-400 border-blue-500/30";
  return "bg-indigo-500/10 text-indigo-400 border-indigo-500/30";
}

// ─── KPI Card ────────────────────────────────────────────────────────────────

function KpiCard({ label, value, unit, trend, status, icon: Icon }: {
  label: string; value: string | number; unit?: string;
  trend?: "up" | "down" | "stable"; status?: "good" | "warn" | "bad";
  icon?: React.ElementType;
}) {
  const statusColors = { good: "#22c55e", warn: "#eab308", bad: "#ef4444" };
  const color = status ? statusColors[status] : "#6366f1";
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="card relative overflow-hidden"
      style={{ borderColor: `${color}40` }}
    >
      <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ background: color }} />
      <div className="flex items-start justify-between mb-3">
        <span className="text-xs text-slate-400 uppercase tracking-wider">{label}</span>
        {Icon && <Icon size={16} style={{ color }} />}
      </div>
      <div className="flex items-baseline gap-1">
        <span className="text-3xl font-bold" style={{ color }}>{value}</span>
        {unit && <span className="text-sm text-slate-400">{unit}</span>}
      </div>
      {trend && (
        <div className="mt-2 flex items-center gap-1 text-xs text-slate-400">
          <TrendingUp size={12} style={{ transform: trend === "down" ? "rotate(180deg)" : undefined }} />
          {trend === "up" ? "Improving" : trend === "down" ? "Declining" : "Stable"}
        </div>
      )}
    </motion.div>
  );
}

// ─── Live Log ────────────────────────────────────────────────────────────────

function LiveLogPanel({ logs }: { logs: LiveLog[] }) {
  const bottomRef = useRef<HTMLDivElement>(null);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [logs]);

  return (
    <div className="bg-black/40 rounded-lg border border-slate-700/50 p-4 h-96 overflow-y-auto font-mono text-xs">
      {logs.length === 0 ? (
        <div className="text-slate-500 text-center mt-8">
          <Terminal className="mx-auto mb-2 opacity-30" size={32} />
          <p>Waiting for test output...</p>
        </div>
      ) : (
        logs.map((log, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            className={`py-0.5 ${
              log.type === "pass" ? "text-green-400" :
              log.type === "fail" ? "text-red-400" :
              log.type === "system" ? "text-indigo-400" :
              "text-slate-300"
            }`}
          >
            <span className="text-slate-600 mr-2">{log.time}</span>
            {log.text}
          </motion.div>
        ))
      )}
      <div ref={bottomRef} />
    </div>
  );
}

// ─── Main App ────────────────────────────────────────────────────────────────

export default function App() {
  const [tab, setTab] = useState<Tab>("overview");
  const [wsStatus, setWsStatus] = useState<"connected" | "disconnected" | "reconnecting">("disconnected");
  const [stats, setStats] = useState<SummaryStats | null>(null);
  const [runs, setRuns] = useState<TestRun[]>([]);
  const [selectedRun, setSelectedRun] = useState<RunDetail | null>(null);
  const [liveLog, setLiveLog] = useState<LiveLog[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [activeSuite, setActiveSuite] = useState("smoke");
  const [chatMessages, setChatMessages] = useState<{ role: "user" | "ai"; text: string }[]>([
    { role: "ai", text: "KariosQA AI ready. Ask me about test results, failures, or say 'run smoke tests' to execute." }
  ]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [passRateTrend, setPassRateTrend] = useState<unknown[]>([]);

  const addLog = useCallback((text: string, type: LiveLog["type"]) => {
    const time = format(new Date(), "HH:mm:ss");
    setLiveLog(prev => [...prev.slice(-200), { time, text, type }]);
  }, []);

  // WebSocket
  useEffect(() => {
    const disconnect = createWsConnection(
      (event: WsEvent) => {
        if (event.event === "connected") {
          setStats(event.stats);
          setRuns(event.recent_runs);
          addLog("KariosQA server connected", "system");
        } else if (event.event === "run_started") {
          setIsRunning(true);
          setLiveLog([]);
          addLog(`▶ Run started: ${event.suite} suite [${event.run_id}]`, "system");
        } else if (event.event === "test_output") {
          addLog(event.line, "output");
        } else if (event.event === "test_passed") {
          addLog(event.line, "pass");
        } else if (event.event === "test_failed") {
          addLog(event.line, "fail");
        } else if (event.event === "run_completed") {
          setIsRunning(false);
          addLog(`✓ Run complete: ${event.passed}/${event.total} passed`, "system");
          // Refresh runs list
          qaApi.getRuns().then(setRuns).catch(console.error);
          qaApi.getStats().then(setStats).catch(console.error);
        } else if (event.event === "run_error") {
          setIsRunning(false);
          addLog(`✗ Run error: ${event.error}`, "fail");
        } else if (event.event === "ai_insights_ready") {
          addLog("🤖 AI analysis complete — check Insights tab", "system");
        }
      },
      setWsStatus
    );
    return disconnect;
  }, [addLog]);

  // Load initial data
  useEffect(() => {
    qaApi.getStats().then(setStats).catch(console.error);
    qaApi.getRuns().then(setRuns).catch(console.error);
    qaApi.getPassRateTrend(14).then(setPassRateTrend).catch(console.error);
  }, []);

  const handleRunTests = async () => {
    setTab("runner");
    setLiveLog([]);
    try {
      await qaApi.triggerRun({ suite: activeSuite });
    } catch (e) {
      addLog(`Failed to start run: ${e}`, "fail");
    }
  };

  const handleSelectRun = async (run: TestRun) => {
    try {
      const detail = await qaApi.getRun(run.run_id);
      setSelectedRun(detail);
      setTab("results");
    } catch (e) {
      console.error(e);
    }
  };

  const handleChat = async () => {
    if (!chatInput.trim() || chatLoading) return;
    const msg = chatInput.trim();
    setChatInput("");
    setChatMessages(prev => [...prev, { role: "user", text: msg }]);
    setChatLoading(true);
    try {
      const res = await qaApi.chat(msg, selectedRun?.run_id);
      setChatMessages(prev => [...prev, { role: "ai", text: res.response }]);
    } catch {
      setChatMessages(prev => [...prev, { role: "ai", text: "Error: Could not reach KariosQA server." }]);
    } finally {
      setChatLoading(false);
    }
  };

  const lastRun = runs[0];
  const lastPassRate = passRate(lastRun);

  const suites = [
    { id: "smoke", label: "Smoke", icon: Zap, desc: "Quick sanity checks" },
    { id: "frontend", label: "Frontend", icon: Eye, desc: "UI & UX tests" },
    { id: "backend", label: "Backend", icon: Shield, desc: "API & WebSocket" },
    { id: "performance", label: "Performance", icon: Activity, desc: "Core Web Vitals" },
    { id: "all", label: "Full Suite", icon: BarChart3, desc: "Everything" },
  ];

  return (
    <div className="min-h-screen" style={{ background: "var(--qa-bg)" }}>
      {/* ── Header ── */}
      <header className="border-b border-slate-800/80 px-6 py-4 flex items-center justify-between sticky top-0 z-50"
        style={{ background: "rgba(10,10,15,0.95)", backdropFilter: "blur(12px)" }}>
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center">
            <Shield size={16} className="text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white tracking-tight">KariosQA</h1>
            <p className="text-xs text-slate-400">Quality Intelligence System</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          {/* WS Status */}
          <div className={`flex items-center gap-2 text-xs px-3 py-1.5 rounded-full border
            ${wsStatus === "connected" ? "border-green-500/30 bg-green-500/10 text-green-400" :
              wsStatus === "reconnecting" ? "border-yellow-500/30 bg-yellow-500/10 text-yellow-400" :
              "border-red-500/30 bg-red-500/10 text-red-400"}`}>
            <span className={`w-2 h-2 rounded-full ${wsStatus === "connected" ? "bg-green-400 pulse-green" :
              wsStatus === "reconnecting" ? "bg-yellow-400" : "bg-red-400"}`} />
            {wsStatus === "connected" ? "Live" : wsStatus === "reconnecting" ? "Reconnecting..." : "Offline"}
          </div>
          {/* Run button */}
          <button
            onClick={handleRunTests}
            disabled={isRunning}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium transition-colors"
          >
            {isRunning ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} />}
            {isRunning ? "Running..." : "Run Tests"}
          </button>
        </div>
      </header>

      {/* ── Nav Tabs ── */}
      <nav className="flex gap-1 px-6 pt-4 pb-0 border-b border-slate-800/50">
        {([
          { id: "overview", label: "Overview", icon: BarChart3 },
          { id: "runner", label: "Test Runner", icon: Terminal },
          { id: "results", label: "Results", icon: CheckCircle },
          { id: "kpis", label: "KPIs", icon: Activity },
          { id: "insights", label: "AI Insights", icon: Brain },
        ] as { id: Tab; label: string; icon: React.ElementType }[]).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm rounded-t-lg border-b-2 transition-all ${
              tab === id
                ? "border-indigo-500 text-white bg-indigo-500/10"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Icon size={14} />
            {label}
            {id === "runner" && isRunning && (
              <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
            )}
          </button>
        ))}
      </nav>

      {/* ── Content ── */}
      <main className="p-6 max-w-7xl mx-auto">
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.15 }}
          >

            {/* ─ Overview ─ */}
            {tab === "overview" && (
              <div className="space-y-6">
                {/* KPI Cards row */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <KpiCard
                    label="Pass Rate"
                    value={lastPassRate || stats?.avg_pass_rate || 0}
                    unit="%"
                    status={lastPassRate >= 95 ? "good" : lastPassRate >= 80 ? "warn" : "bad"}
                    icon={CheckCircle}
                    trend={lastPassRate >= 90 ? "stable" : "down"}
                  />
                  <KpiCard
                    label="Total Runs"
                    value={stats?.total_runs || 0}
                    icon={Activity}
                  />
                  <KpiCard
                    label="Last Run Tests"
                    value={lastRun?.total_tests || 0}
                    icon={BarChart3}
                  />
                  <KpiCard
                    label="Failures"
                    value={lastRun?.failed || 0}
                    status={lastRun?.failed === 0 ? "good" : lastRun?.failed && lastRun.failed < 3 ? "warn" : "bad"}
                    icon={XCircle}
                  />
                </div>

                {/* Pass rate trend chart */}
                {passRateTrend.length > 0 && (
                  <div className="card">
                    <h3 className="text-sm font-semibold text-slate-300 mb-4 flex items-center gap-2">
                      <TrendingUp size={16} className="text-indigo-400" />
                      Pass Rate Trend (14 days)
                    </h3>
                    <ResponsiveContainer width="100%" height={180}>
                      <AreaChart data={passRateTrend as Record<string, unknown>[]}>
                        <defs>
                          <linearGradient id="passGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="started_at" tickFormatter={(v: string) => format(new Date(v), "MM/dd")}
                          stroke="#475569" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} stroke="#475569" tick={{ fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{ background: "#1a1a26", border: "1px solid #2a2a3d", borderRadius: 8 }}
                          labelFormatter={(v: string) => format(new Date(v), "MMM d HH:mm")}
                          formatter={(v: unknown) => [`${v}%`, "Pass Rate"]}
                        />
                        <Area type="monotone" dataKey="pass_rate" stroke="#6366f1" fill="url(#passGrad)"
                          strokeWidth={2} dot={{ fill: "#6366f1", r: 3 }} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {/* Recent runs */}
                <div className="card">
                  <h3 className="text-sm font-semibold text-slate-300 mb-4 flex items-center gap-2">
                    <Clock size={16} className="text-indigo-400" />
                    Recent Runs
                  </h3>
                  {runs.length === 0 ? (
                    <div className="text-center py-8 text-slate-500">
                      <Activity className="mx-auto mb-2 opacity-30" size={32} />
                      <p>No runs yet. Click "Run Tests" to start.</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {runs.slice(0, 8).map((run) => (
                        <button
                          key={run.run_id}
                          onClick={() => handleSelectRun(run)}
                          className="w-full flex items-center justify-between p-3 rounded-lg bg-slate-800/30 hover:bg-slate-700/30 transition-colors text-left"
                        >
                          <div className="flex items-center gap-3">
                            <span className={`w-2 h-2 rounded-full`} style={{ background: statusColor(run.status) }} />
                            <div>
                              <div className="text-sm text-white font-mono">{run.run_id}</div>
                              <div className="text-xs text-slate-400">
                                {formatDistanceToNow(new Date(run.started_at), { addSuffix: true })} · {run.triggered_by}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-4 text-xs">
                            <span className="text-green-400">{run.passed}✓</span>
                            <span className="text-red-400">{run.failed}✗</span>
                            <span className="text-slate-400">{passRate(run)}%</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ─ Test Runner ─ */}
            {tab === "runner" && (
              <div className="space-y-6">
                {/* Suite selector */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  {suites.map(({ id, label, icon: Icon, desc }) => (
                    <button
                      key={id}
                      onClick={() => setActiveSuite(id)}
                      className={`card text-left p-4 transition-all ${
                        activeSuite === id ? "border-indigo-500 bg-indigo-500/10" : "hover:border-indigo-500/50"
                      }`}
                    >
                      <Icon size={20} className={activeSuite === id ? "text-indigo-400" : "text-slate-400"} />
                      <div className="mt-2 text-sm font-medium">{label}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{desc}</div>
                    </button>
                  ))}
                </div>

                {/* Controls */}
                <div className="flex items-center gap-3">
                  <button
                    onClick={handleRunTests}
                    disabled={isRunning}
                    className="flex items-center gap-2 px-6 py-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium transition-colors"
                  >
                    {isRunning ? <RefreshCw size={16} className="animate-spin" /> : <Play size={16} />}
                    {isRunning ? `Running ${activeSuite}...` : `Run ${activeSuite} suite`}
                  </button>
                  {isRunning && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="flex items-center gap-2 text-blue-400 text-sm"
                    >
                      <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                      Tests running — streaming output below
                    </motion.div>
                  )}
                </div>

                {/* Live log */}
                <div>
                  <h3 className="text-sm font-semibold text-slate-300 mb-3 flex items-center gap-2">
                    <Terminal size={16} className="text-indigo-400" />
                    Live Output
                    {isRunning && <span className="text-xs text-blue-400 animate-pulse">● LIVE</span>}
                  </h3>
                  <LiveLogPanel logs={liveLog} />
                </div>
              </div>
            )}

            {/* ─ Results ─ */}
            {tab === "results" && (
              <div className="space-y-4">
                {!selectedRun ? (
                  <div className="text-center py-16 text-slate-500">
                    <CheckCircle className="mx-auto mb-2 opacity-30" size={40} />
                    <p>Select a run from Overview to see detailed results</p>
                  </div>
                ) : (
                  <>
                    {/* Run header */}
                    <div className="card">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-mono text-sm text-indigo-300">{selectedRun.run_id}</div>
                          <div className="text-xs text-slate-400 mt-1">
                            {format(new Date(selectedRun.started_at), "PPpp")}
                          </div>
                        </div>
                        <div className="flex gap-6 text-sm">
                          <div className="text-center">
                            <div className="text-2xl font-bold text-green-400">{selectedRun.passed}</div>
                            <div className="text-xs text-slate-400">Passed</div>
                          </div>
                          <div className="text-center">
                            <div className="text-2xl font-bold text-red-400">{selectedRun.failed}</div>
                            <div className="text-xs text-slate-400">Failed</div>
                          </div>
                          <div className="text-center">
                            <div className="text-2xl font-bold text-yellow-400">{selectedRun.skipped}</div>
                            <div className="text-xs text-slate-400">Skipped</div>
                          </div>
                          <div className="text-center">
                            <div className="text-2xl font-bold text-indigo-400">{passRate(selectedRun)}%</div>
                            <div className="text-xs text-slate-400">Pass Rate</div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Test results */}
                    <div className="space-y-1">
                      {selectedRun.results.map((r) => (
                        <motion.div
                          key={r.id}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          className="flex items-start gap-3 p-3 rounded-lg bg-slate-800/20 hover:bg-slate-800/40 transition-colors"
                        >
                          {r.status === "passed" ? (
                            <CheckCircle size={16} className="text-green-400 mt-0.5 flex-shrink-0" />
                          ) : r.status === "failed" ? (
                            <XCircle size={16} className="text-red-400 mt-0.5 flex-shrink-0" />
                          ) : (
                            <Clock size={16} className="text-yellow-400 mt-0.5 flex-shrink-0" />
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="text-sm text-slate-200 font-medium truncate">{r.test_name}</div>
                            <div className="text-xs text-slate-500">{r.suite} · {r.project} · {r.duration_ms}ms</div>
                            {r.error_message && (
                              <div className="mt-1 text-xs text-red-300 bg-red-500/10 rounded p-2 font-mono">
                                {r.error_message.slice(0, 200)}
                              </div>
                            )}
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ─ KPIs ─ */}
            {tab === "kpis" && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {[
                    { name: "lcp_ms", label: "LCP (ms)", good: 2500, bad: 4000, color: "#6366f1" },
                    { name: "fcp_ms", label: "FCP (ms)", good: 1800, bad: 3000, color: "#22c55e" },
                    { name: "health_latency_ms", label: "Health Latency (ms)", good: 500, bad: 1000, color: "#3b82f6" },
                    { name: "cls_score", label: "CLS Score", good: 0.1, bad: 0.25, color: "#eab308" },
                  ].map(({ name, label, good, bad, color }) => (
                    <KpiTrendCard key={name} kpiName={name} label={label} good={good} bad={bad} color={color} />
                  ))}
                </div>
              </div>
            )}

            {/* ─ AI Insights ─ */}
            {tab === "insights" && (
              <div className="space-y-6">
                {/* Insights from runs */}
                {selectedRun?.insights && selectedRun.insights.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
                      <Brain size={16} className="text-indigo-400" />
                      AI Analysis — {selectedRun.run_id}
                    </h3>
                    {selectedRun.insights.map((insight) => {
                      let parsed: Record<string, unknown> = {};
                      try { parsed = JSON.parse(insight.content); } catch {}
                      return (
                        <div key={insight.id} className={`card border-l-4 ${
                          insight.severity === "critical" || insight.severity === "high"
                            ? "border-l-red-500"
                            : insight.severity === "medium"
                            ? "border-l-yellow-500"
                            : "border-l-indigo-500"
                        }`}>
                          <div className="flex items-center gap-2 mb-2">
                            <AlertTriangle size={14} className={
                              insight.severity === "critical" ? "text-red-400" :
                              insight.severity === "medium" ? "text-yellow-400" : "text-indigo-400"
                            } />
                            <span className="text-xs font-medium uppercase text-slate-400">{insight.insight_type}</span>
                            {insight.test_name && <span className="text-xs text-slate-500">· {insight.test_name}</span>}
                          </div>
                          {parsed.root_cause && <p className="text-sm font-medium text-white mb-1">{parsed.root_cause as string}</p>}
                          {parsed.explanation && <p className="text-xs text-slate-400 mb-2">{parsed.explanation as string}</p>}
                          {parsed.fix_suggestion && (
                            <div className="bg-green-500/10 border border-green-500/20 rounded p-2 text-xs text-green-300">
                              💡 {parsed.fix_suggestion as string}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Chat with KariosQA AI */}
                <div className="card">
                  <h3 className="text-sm font-semibold text-slate-300 mb-4 flex items-center gap-2">
                    <MessageSquare size={16} className="text-indigo-400" />
                    Chat with KariosQA AI
                  </h3>
                  <div className="h-72 overflow-y-auto space-y-3 mb-4 p-2">
                    {chatMessages.map((msg, i) => (
                      <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[80%] rounded-xl px-4 py-2 text-sm ${
                          msg.role === "user"
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-700/50 text-slate-200"
                        }`}>
                          {msg.text}
                        </div>
                      </div>
                    ))}
                    {chatLoading && (
                      <div className="flex justify-start">
                        <div className="bg-slate-700/50 rounded-xl px-4 py-2">
                          <div className="flex gap-1">
                            {[0, 1, 2].map(i => (
                              <span key={i} className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce"
                                style={{ animationDelay: `${i * 0.15}s` }} />
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={chatInput}
                      onChange={e => setChatInput(e.target.value)}
                      onKeyDown={e => e.key === "Enter" && !e.shiftKey && handleChat()}
                      placeholder="Ask about failures, run tests, or get recommendations..."
                      className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-4 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      onClick={handleChat}
                      disabled={chatLoading || !chatInput.trim()}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-lg text-white"
                    >
                      <Play size={14} />
                    </button>
                  </div>
                </div>
              </div>
            )}

          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}

// ─── KPI Trend Card (fetches its own data) ────────────────────────────────────

function KpiTrendCard({ kpiName, label, good, bad, color }: {
  kpiName: string; label: string; good: number; bad: number; color: string;
}) {
  const [data, setData] = useState<unknown[]>([]);
  useEffect(() => {
    qaApi.getKpiTrend(kpiName, 30).then(setData).catch(console.error);
  }, [kpiName]);

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-sm font-medium text-slate-300">{label}</h4>
        <div className="flex gap-3 text-xs text-slate-400">
          <span style={{ color: "#22c55e" }}>Good &lt;{good}</span>
          <span style={{ color: "#ef4444" }}>Bad &gt;{bad}</span>
        </div>
      </div>
      {data.length === 0 ? (
        <div className="text-center py-8 text-slate-600 text-xs">No data yet — run tests first</div>
      ) : (
        <ResponsiveContainer width="100%" height={140}>
          <LineChart data={data as Record<string, unknown>[]}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="run_started" tickFormatter={(v: string) => format(new Date(v), "MM/dd")}
              stroke="#475569" tick={{ fontSize: 10 }} />
            <YAxis stroke="#475569" tick={{ fontSize: 10 }} />
            <Tooltip
              contentStyle={{ background: "#1a1a26", border: "1px solid #2a2a3d", borderRadius: 8 }}
              formatter={(v: unknown) => [v, label]}
            />
            <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2}
              dot={(props) => {
                const { cx, cy, value } = props;
                const fillColor = value <= good ? "#22c55e" : value <= bad ? "#eab308" : "#ef4444";
                return <circle key={`dot-${cx}-${cy}`} cx={cx} cy={cy} r={3} fill={fillColor} stroke="none" />;
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
