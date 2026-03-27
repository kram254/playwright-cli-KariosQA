"""
KariosQA — QA Server
FastAPI + WebSocket server that orchestrates tests, stores metrics,
and serves the dashboard API. This is the brain of KariosQA.
"""

import asyncio
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Optional

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# Add current dir to path
sys.path.insert(0, str(Path(__file__).parent))

from metrics_store import (
    init_db,
    get_recent_runs,
    get_run,
    get_run_results,
    get_run_kpis,
    get_run_insights,
    get_kpi_trend,
    get_pass_rate_trend,
    get_summary_stats,
    save_insight,
)
from test_orchestrator import TestOrchestrator
from ai_analyzer import analyze_failure, analyze_run_summary, chat_with_qa

# ─── App Setup ───────────────────────────────────────────────────────────────

app = FastAPI(
    title="KariosQA Server",
    description="Quality Intelligence System for Karios AI",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize database
init_db()

# ─── WebSocket Connection Manager ────────────────────────────────────────────

class ConnectionManager:
    def __init__(self):
        self.active: list[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active.append(ws)

    def disconnect(self, ws: WebSocket):
        if ws in self.active:
            self.active.remove(ws)

    async def broadcast(self, data: dict):
        disconnected = []
        for ws in self.active:
            try:
                await ws.send_json(data)
            except Exception:
                disconnected.append(ws)
        for ws in disconnected:
            self.disconnect(ws)


manager = ConnectionManager()


# ─── Models ──────────────────────────────────────────────────────────────────

class RunRequest(BaseModel):
    suite: str = "smoke"
    grep: str = ""
    headed: bool = False
    project: str = ""
    triggered_by: str = "api"


class ChatRequest(BaseModel):
    message: str
    run_id: Optional[str] = None


# ─── WebSocket ───────────────────────────────────────────────────────────────

@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await manager.connect(ws)
    try:
        # Send connection confirmation with current state
        stats = get_summary_stats()
        recent = get_recent_runs(5)
        await ws.send_json({
            "event": "connected",
            "message": "KariosQA connected",
            "stats": stats,
            "recent_runs": recent,
        })
        # Keep connection alive
        while True:
            try:
                data = await asyncio.wait_for(ws.receive_text(), timeout=30)
                msg = json.loads(data)
                if msg.get("type") == "ping":
                    await ws.send_json({"event": "pong", "time": datetime.utcnow().isoformat()})
            except asyncio.TimeoutError:
                await ws.send_json({"event": "heartbeat", "time": datetime.utcnow().isoformat()})
    except WebSocketDisconnect:
        manager.disconnect(ws)


# ─── API Routes ──────────────────────────────────────────────────────────────

@app.get("/")
async def root():
    return {
        "name": "KariosQA",
        "version": "1.0.0",
        "status": "operational",
        "dashboard": "http://localhost:5174",
        "docs": "/docs",
    }


@app.get("/api/stats")
async def get_stats():
    return get_summary_stats()


@app.get("/api/runs")
async def get_runs(limit: int = 20):
    return get_recent_runs(limit)


@app.get("/api/runs/{run_id}")
async def get_run_detail(run_id: str):
    run = get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
    results = get_run_results(run_id)
    kpis = get_run_kpis(run_id)
    insights = get_run_insights(run_id)
    return {**run, "results": results, "kpis": kpis, "insights": insights}


@app.get("/api/trends/pass-rate")
async def get_pass_rate(days: int = 30):
    return get_pass_rate_trend(days)


@app.get("/api/trends/kpi/{kpi_name}")
async def get_kpi_trend_data(kpi_name: str, days: int = 30):
    return get_kpi_trend(kpi_name, days)


@app.post("/api/run")
async def trigger_run(req: RunRequest, background_tasks: BackgroundTasks):
    """Trigger a test run. Streams progress via WebSocket."""

    async def broadcast(msg: dict):
        await manager.broadcast(msg)

    orchestrator = TestOrchestrator(broadcast_fn=broadcast)

    async def run_and_analyze():
        result = await orchestrator.run_suite(
            suite=req.suite,
            grep=req.grep,
            headed=req.headed,
            project=req.project,
            triggered_by=req.triggered_by,
        )
        # Auto-analyze failures with AI
        if result.get("failed", 0) > 0:
            run_id = result["run_id"]
            results = get_run_results(run_id)
            kpis = get_run_kpis(run_id)
            failed = [r for r in results if r["status"] == "failed"]
            summary = await analyze_run_summary(result, failed, kpis)
            save_insight(run_id, json.dumps(summary), insight_type="run_summary", severity="info")
            # Analyze top 3 failures individually
            for test in failed[:3]:
                insight = await analyze_failure(
                    test_name=test["test_name"],
                    error_message=test.get("error_message", ""),
                    error_stack=test.get("error_stack", ""),
                    suite_context=failed,
                )
                save_insight(
                    run_id,
                    json.dumps(insight),
                    insight_type="failure_analysis",
                    test_name=test["test_name"],
                    severity=insight.get("severity", "medium"),
                )
            # Broadcast AI insights to dashboard
            await manager.broadcast({
                "event": "ai_insights_ready",
                "run_id": run_id,
                "summary": summary,
            })

    background_tasks.add_task(run_and_analyze)
    return {"status": "started", "message": f"Running '{req.suite}' suite — watch WebSocket for live updates"}


@app.post("/api/analyze/{run_id}")
async def analyze_run(run_id: str):
    """Trigger AI analysis for an existing run."""
    run = get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
    results = get_run_results(run_id)
    kpis = get_run_kpis(run_id)
    failed = [r for r in results if r["status"] == "failed"]
    summary = await analyze_run_summary(run, failed, kpis)
    save_insight(run_id, json.dumps(summary), insight_type="run_summary")
    return summary


@app.post("/api/chat")
async def qa_chat(req: ChatRequest):
    """Chat with the KariosQA AI assistant."""
    run_context = None
    if req.run_id:
        run = get_run(req.run_id)
        if run:
            results = get_run_results(req.run_id)
            failed = [r for r in results if r["status"] == "failed"]
            total = run.get("total_tests", 0)
            passed = run.get("passed", 0)
            run_context = {
                "run_id": req.run_id,
                "status": run.get("status"),
                "pass_rate": round(passed / total * 100, 1) if total > 0 else 0,
                "recent_failures": [
                    {"test_name": r["test_name"], "error": r.get("error_message", "")[:100]}
                    for r in failed[:5]
                ],
            }
    response = await chat_with_qa(req.message, run_context)
    return {"response": response}


@app.get("/api/kpis")
async def get_kpi_dashboard():
    """Return current KPI dashboard data."""
    trends = {
        "pass_rate": get_pass_rate_trend(30),
        "lcp": get_kpi_trend("lcp_ms", 30),
        "fcp": get_kpi_trend("fcp_ms", 30),
        "health_latency": get_kpi_trend("health_latency_ms", 30),
        "chat_latency": get_kpi_trend("chat_latency_ms", 30),
    }
    stats = get_summary_stats()
    return {"stats": stats, "trends": trends}


@app.get("/api/report")
async def get_html_report():
    """Return the latest Playwright HTML report index."""
    report_path = Path(__file__).parent.parent / "playwright-report" / "index.html"
    if report_path.exists():
        return FileResponse(str(report_path))
    raise HTTPException(status_code=404, detail="No report available — run tests first")


# ─── Dashboard static files ───────────────────────────────────────────────────
DASHBOARD_DIST = Path(__file__).parent.parent / "dashboard" / "dist"
if DASHBOARD_DIST.exists():
    app.mount("/dashboard", StaticFiles(directory=str(DASHBOARD_DIST), html=True), name="dashboard")


# ─── Entry Point ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    port = int(os.environ.get("KARIOSQA_PORT", 7474))
    print(f"""
╔═══════════════════════════════════════════════╗
║          KariosQA Server v1.0.0               ║
║  Quality Intelligence System for Karios AI   ║
╠═══════════════════════════════════════════════╣
║  API:       http://localhost:{port}            ║
║  Docs:      http://localhost:{port}/docs       ║
║  WebSocket: ws://localhost:{port}/ws           ║
║  Dashboard: http://localhost:5174             ║
╚═══════════════════════════════════════════════╝
    """)
    uvicorn.run("qa_server:app", host="0.0.0.0", port=port, reload=True, log_level="info")
