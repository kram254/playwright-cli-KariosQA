"""
KariosQA — Metrics Store
SQLite database for persisting test results, KPI trends, and historical data.
"""

import sqlite3
import json
import os
from datetime import datetime, timedelta
from typing import Optional
from pathlib import Path

DB_PATH = Path(__file__).parent / "kariosqa.db"


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with get_conn() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS test_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id TEXT UNIQUE NOT NULL,
                started_at TEXT NOT NULL,
                finished_at TEXT,
                status TEXT NOT NULL DEFAULT 'running',
                total_tests INTEGER DEFAULT 0,
                passed INTEGER DEFAULT 0,
                failed INTEGER DEFAULT 0,
                skipped INTEGER DEFAULT 0,
                duration_ms INTEGER DEFAULT 0,
                metadata JSON,
                triggered_by TEXT DEFAULT 'manual'
            );

            CREATE TABLE IF NOT EXISTS test_results (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id TEXT NOT NULL,
                suite TEXT NOT NULL,
                test_name TEXT NOT NULL,
                status TEXT NOT NULL,
                duration_ms INTEGER DEFAULT 0,
                error_message TEXT,
                error_stack TEXT,
                retries INTEGER DEFAULT 0,
                project TEXT,
                tags TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (run_id) REFERENCES test_runs(run_id)
            );

            CREATE TABLE IF NOT EXISTS kpi_snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id TEXT NOT NULL,
                kpi_name TEXT NOT NULL,
                value REAL NOT NULL,
                unit TEXT,
                threshold REAL,
                status TEXT,
                captured_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (run_id) REFERENCES test_runs(run_id)
            );

            CREATE TABLE IF NOT EXISTS ai_insights (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id TEXT NOT NULL,
                test_name TEXT,
                insight_type TEXT NOT NULL,
                content TEXT NOT NULL,
                severity TEXT DEFAULT 'info',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (run_id) REFERENCES test_runs(run_id)
            );

            CREATE INDEX IF NOT EXISTS idx_test_results_run ON test_results(run_id);
            CREATE INDEX IF NOT EXISTS idx_kpi_run ON kpi_snapshots(run_id);
            CREATE INDEX IF NOT EXISTS idx_runs_status ON test_runs(status);
        """)
    print(f"[OK] KariosQA database initialized at {DB_PATH}")


def create_run(run_id: str, triggered_by: str = "manual", metadata: dict = None) -> dict:
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO test_runs (run_id, started_at, status, triggered_by, metadata)
               VALUES (?, ?, 'running', ?, ?)""",
            (run_id, datetime.utcnow().isoformat(), triggered_by, json.dumps(metadata or {})),
        )
    return {"run_id": run_id, "status": "running"}


def update_run(run_id: str, **kwargs):
    if not kwargs:
        return
    fields = ", ".join(f"{k} = ?" for k in kwargs)
    values = list(kwargs.values()) + [run_id]
    with get_conn() as conn:
        conn.execute(f"UPDATE test_runs SET {fields} WHERE run_id = ?", values)


def save_result(run_id: str, result: dict):
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO test_results
               (run_id, suite, test_name, status, duration_ms, error_message, error_stack, retries, project, tags)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                run_id,
                result.get("suite", "unknown"),
                result.get("name", "unknown"),
                result.get("status", "unknown"),
                result.get("duration", 0),
                result.get("error"),
                result.get("stack"),
                result.get("retries", 0),
                result.get("project", "default"),
                json.dumps(result.get("tags", [])),
            ),
        )


def save_kpi(run_id: str, name: str, value: float, unit: str = "", threshold: float = None):
    status = "pass"
    if threshold is not None:
        status = "pass" if value <= threshold else "fail"
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO kpi_snapshots (run_id, kpi_name, value, unit, threshold, status)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (run_id, name, value, unit, threshold, status),
        )


def save_insight(run_id: str, content: str, insight_type: str = "analysis", test_name: str = None, severity: str = "info"):
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO ai_insights (run_id, test_name, insight_type, content, severity)
               VALUES (?, ?, ?, ?, ?)""",
            (run_id, test_name, insight_type, content, severity),
        )


def get_run(run_id: str) -> Optional[dict]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM test_runs WHERE run_id = ?", (run_id,)).fetchone()
        return dict(row) if row else None


def get_recent_runs(limit: int = 20) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM test_runs ORDER BY started_at DESC LIMIT ?", (limit,)
        ).fetchall()
        return [dict(r) for r in rows]


def get_run_results(run_id: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM test_results WHERE run_id = ? ORDER BY suite, test_name",
            (run_id,),
        ).fetchall()
        return [dict(r) for r in rows]


def get_run_kpis(run_id: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM kpi_snapshots WHERE run_id = ?", (run_id,)
        ).fetchall()
        return [dict(r) for r in rows]


def get_run_insights(run_id: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM ai_insights WHERE run_id = ? ORDER BY created_at DESC",
            (run_id,),
        ).fetchall()
        return [dict(r) for r in rows]


def get_kpi_trend(kpi_name: str, days: int = 30) -> list[dict]:
    """Get KPI trend data for the last N days."""
    since = (datetime.utcnow() - timedelta(days=days)).isoformat()
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT k.*, r.started_at as run_started
               FROM kpi_snapshots k
               JOIN test_runs r ON k.run_id = r.run_id
               WHERE k.kpi_name = ? AND r.started_at > ?
               ORDER BY r.started_at ASC""",
            (kpi_name, since),
        ).fetchall()
        return [dict(r) for r in rows]


def get_pass_rate_trend(days: int = 30) -> list[dict]:
    """Get pass rate trend for dashboard chart."""
    since = (datetime.utcnow() - timedelta(days=days)).isoformat()
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT run_id, started_at, total_tests, passed, failed, skipped,
                      CASE WHEN total_tests > 0
                           THEN ROUND(passed * 100.0 / total_tests, 1)
                           ELSE 0 END as pass_rate
               FROM test_runs
               WHERE started_at > ? AND status = 'completed'
               ORDER BY started_at ASC""",
            (since,),
        ).fetchall()
        return [dict(r) for r in rows]


def get_summary_stats() -> dict:
    """Overall summary stats for the dashboard KPI cards."""
    with get_conn() as conn:
        total_runs = conn.execute("SELECT COUNT(*) FROM test_runs").fetchone()[0]
        last_run = conn.execute(
            "SELECT * FROM test_runs ORDER BY started_at DESC LIMIT 1"
        ).fetchone()
        avg_pass_rate = conn.execute(
            """SELECT AVG(CASE WHEN total_tests > 0
                              THEN passed * 100.0 / total_tests
                              ELSE 0 END)
               FROM test_runs WHERE status = 'completed' AND total_tests > 0"""
        ).fetchone()[0]
        return {
            "total_runs": total_runs,
            "last_run": dict(last_run) if last_run else None,
            "avg_pass_rate": round(avg_pass_rate or 0, 1),
        }


if __name__ == "__main__":
    init_db()
