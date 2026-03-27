"""
KariosQA — Test Orchestrator
Runs Playwright tests, parses results, and feeds data into the metrics store.
Streams real-time progress via WebSocket to the dashboard.
"""

import asyncio
import json
import os
import subprocess
import uuid
from datetime import datetime
from pathlib import Path
from typing import AsyncGenerator, Callable, Optional

from metrics_store import (
    create_run,
    update_run,
    save_result,
    save_kpi,
    get_run,
)

KARIOSQA_ROOT = Path(__file__).parent.parent
RESULTS_FILE = KARIOSQA_ROOT / "test-results" / "results.json"


class TestOrchestrator:
    def __init__(self, broadcast_fn: Optional[Callable] = None):
        self.broadcast = broadcast_fn or (lambda msg: None)

    async def run_suite(
        self,
        suite: str = "all",
        grep: str = "",
        headed: bool = False,
        project: str = "",
        triggered_by: str = "manual",
    ) -> dict:
        run_id = f"run_{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:6]}"
        create_run(run_id, triggered_by=triggered_by, metadata={"suite": suite, "grep": grep})

        await self._broadcast_event("run_started", {"run_id": run_id, "suite": suite})

        cmd = self._build_command(suite, grep, headed, project, run_id)

        try:
            result = await self._execute(cmd, run_id)
            stats = await self._parse_results(run_id, result)
            update_run(
                run_id,
                status="completed",
                finished_at=datetime.utcnow().isoformat(),
                total_tests=stats["total"],
                passed=stats["passed"],
                failed=stats["failed"],
                skipped=stats["skipped"],
                duration_ms=stats["duration_ms"],
            )
            await self._broadcast_event("run_completed", {**stats, "run_id": run_id})
            return {**stats, "run_id": run_id, "status": "completed"}

        except Exception as e:
            update_run(run_id, status="error", finished_at=datetime.utcnow().isoformat())
            await self._broadcast_event("run_error", {"run_id": run_id, "error": str(e)})
            return {"run_id": run_id, "status": "error", "error": str(e)}

    def _build_command(
        self, suite: str, grep: str, headed: bool, project: str, run_id: str
    ) -> list[str]:
        cmd = ["npx", "playwright", "test"]

        if suite != "all":
            suite_paths = {
                "frontend": "tests/frontend/",
                "backend": "tests/backend/",
                "performance": "tests/performance/",
                "visual": "tests/visual/",
                "smoke": "",  # uses --grep
                "accessibility": "tests/frontend/accessibility.spec.ts",
            }
            path = suite_paths.get(suite, f"tests/{suite}/")
            if path:
                cmd.append(path)

        if suite == "smoke" or grep == "@smoke":
            cmd += ["--grep", "@smoke"]
        elif grep:
            cmd += ["--grep", grep]

        if headed:
            cmd.append("--headed")

        if project:
            cmd += ["--project", project]

        cmd += ["--reporter", "json,list"]
        os.makedirs(KARIOSQA_ROOT / "test-results", exist_ok=True)

        return cmd

    async def _execute(self, cmd: list[str], run_id: str) -> subprocess.CompletedProcess:
        env = {**os.environ, "PLAYWRIGHT_JSON_OUTPUT_NAME": str(RESULTS_FILE)}
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=str(KARIOSQA_ROOT),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            env=env,
        )

        async def stream_output():
            assert proc.stdout
            async for line in proc.stdout:
                text = line.decode("utf-8", errors="replace").rstrip()
                if text:
                    await self._broadcast_event("test_output", {"run_id": run_id, "line": text})
                    # Parse inline Playwright output for live updates
                    await self._parse_live_line(run_id, text)

        await stream_output()
        await proc.wait()

        return proc

    async def _parse_live_line(self, run_id: str, line: str):
        """Parse Playwright list reporter output for live pass/fail events."""
        # ✓  chat.spec.ts › Chat UI › renders chat interface
        # ✗  chat.spec.ts › Chat UI › some test
        if line.startswith("  ✓") or "passed" in line.lower():
            await self._broadcast_event(
                "test_passed", {"run_id": run_id, "line": line.strip()}
            )
        elif line.startswith("  ✗") or line.startswith("  ×") or "failed" in line.lower():
            await self._broadcast_event(
                "test_failed", {"run_id": run_id, "line": line.strip()}
            )

    async def _parse_results(self, run_id: str, proc) -> dict:
        stats = {"total": 0, "passed": 0, "failed": 0, "skipped": 0, "duration_ms": 0, "suites": []}

        if not RESULTS_FILE.exists():
            return stats

        try:
            with open(RESULTS_FILE) as f:
                data = json.load(f)
        except Exception as e:
            print(f"Failed to parse results JSON: {e}")
            return stats

        # Parse Playwright JSON reporter output
        stats["duration_ms"] = data.get("stats", {}).get("duration", 0)

        def walk_suites(suites: list, suite_name: str = ""):
            for suite in suites:
                name = suite.get("title", suite_name)
                for spec in suite.get("specs", []):
                    for test in spec.get("tests", []):
                        status = test.get("status", "unknown")
                        if status == "expected":
                            status = "passed"
                        elif status == "unexpected":
                            status = "failed"

                        result_data = {
                            "name": spec.get("title", ""),
                            "suite": name,
                            "status": status,
                            "duration": sum(
                                r.get("duration", 0) for r in test.get("results", [])
                            ),
                            "error": None,
                            "stack": None,
                            "retries": len(test.get("results", [])) - 1,
                            "project": test.get("projectName", ""),
                            "tags": [],
                        }

                        # Extract first error
                        for r in test.get("results", []):
                            for err in r.get("errors", []):
                                result_data["error"] = err.get("message", "")[:500]
                                result_data["stack"] = err.get("stack", "")[:1000]
                                break
                            if result_data["error"]:
                                break

                        save_result(run_id, result_data)

                        if status == "passed":
                            stats["passed"] += 1
                        elif status == "failed":
                            stats["failed"] += 1
                        elif status in ("skipped", "pending"):
                            stats["skipped"] += 1

                        stats["total"] += 1

                # Recurse
                walk_suites(suite.get("suites", []), name)

        walk_suites(data.get("suites", []))

        # Extract KPI metrics from test output
        await self._extract_kpis(run_id)

        return stats

    async def _extract_kpis(self, run_id: str):
        """Extract KPI data from console.log output in test results."""
        if not RESULTS_FILE.exists():
            return
        try:
            with open(RESULTS_FILE) as f:
                data = json.load(f)
            raw = json.dumps(data)
            # Look for patterns like "LCP: 1234ms", "FCP: 567ms", etc.
            import re
            kpi_patterns = {
                "lcp_ms": r"LCP:\s*(\d+(?:\.\d+)?)\s*ms",
                "fcp_ms": r"FCP:\s*(\d+(?:\.\d+)?)\s*ms",
                "ttfb_ms": r"TTFB:\s*(\d+(?:\.\d+)?)\s*ms",
                "cls_score": r"CLS:\s*(\d+(?:\.\d+)?)",
                "health_latency_ms": r"Health endpoint latency:\s*(\d+(?:\.\d+)?)\s*ms",
                "chat_latency_ms": r"Chat API latency:\s*(\d+(?:\.\d+)?)\s*ms",
                "api_throughput_rps": r"RPS:\s*(\d+(?:\.\d+)?)",
            }
            thresholds = {
                "lcp_ms": 4000,
                "fcp_ms": 3000,
                "ttfb_ms": 1600,
                "cls_score": 0.25,
                "health_latency_ms": 1000,
                "chat_latency_ms": 30000,
            }
            for name, pattern in kpi_patterns.items():
                match = re.search(pattern, raw)
                if match:
                    value = float(match.group(1))
                    unit = "ms" if name.endswith("_ms") else ("rps" if name.endswith("_rps") else "score")
                    save_kpi(run_id, name, value, unit, thresholds.get(name))
        except Exception as e:
            print(f"KPI extraction error: {e}")

    async def _broadcast_event(self, event: str, data: dict):
        try:
            await self.broadcast({"event": event, **data})
        except Exception:
            pass


# ─── CLI usage ───────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import sys

    suite = sys.argv[1] if len(sys.argv) > 1 else "smoke"

    async def main():
        def print_event(msg):
            print(f"[EVENT] {msg.get('event')}: {json.dumps(msg)[:200]}")

        orch = TestOrchestrator(broadcast_fn=print_event)
        result = await orch.run_suite(suite=suite)
        print(f"\n{'='*50}")
        print(f"Run ID:  {result['run_id']}")
        print(f"Status:  {result['status']}")
        print(f"Total:   {result.get('total', 0)}")
        print(f"Passed:  {result.get('passed', 0)}")
        print(f"Failed:  {result.get('failed', 0)}")
        print(f"Skipped: {result.get('skipped', 0)}")
        print(f"{'='*50}")

    asyncio.run(main())
