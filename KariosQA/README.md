# KariosQA — Quality Intelligence System

> Full-stack test automation and QA intelligence platform for Karios AI

## Architecture

```
KariosQA/
├── tests/                    ← Playwright test suites
│   ├── frontend/             ← UI, Chat, Sidebar, Accessibility
│   ├── backend/              ← Health, Chat API, Workflows
│   ├── performance/          ← Core Web Vitals, API benchmarks
│   └── visual/               ← Screenshot regression
├── agent/                    ← Python QA orchestration server
│   ├── qa_server.py          ← FastAPI + WebSocket (port 7474)
│   ├── test_orchestrator.py  ← Runs Playwright, parses results
│   ├── ai_analyzer.py        ← Claude-powered failure analysis
│   └── metrics_store.py      ← SQLite metrics + trend database
└── dashboard/                ← React dashboard (port 5174)
    └── src/App.tsx           ← Full UI with KPIs, trends, AI chat
```

## Quick Start

### Option A: One-Click (Windows)
```
Double-click START-KARIOSQA.bat
```

### Option B: Manual

1. **Install dependencies**
   ```bash
   npm install
   npx playwright install chromium firefox
   cd dashboard && npm install && cd ..
   pip install -r agent/requirements.txt
   ```

2. **Configure environment**
   ```bash
   cp agent/.env.example agent/.env
   # Add your ANTHROPIC_API_KEY for AI analysis
   ```

3. **Start QA server**
   ```bash
   cd agent && python qa_server.py
   ```

4. **Start dashboard**
   ```bash
   cd dashboard && npm run dev
   ```

5. **Open dashboard**: http://localhost:5174

## Running Tests

```bash
# Smoke tests (fast, critical path)
npm run test:smoke

# Frontend UI tests
npm run test:frontend

# Backend API tests
npm run test:backend

# Performance / Core Web Vitals
npm run test:performance

# Visual regression
npm run test:visual

# Everything
npm test

# With browser visible
npm run test:headed

# Generate tests for a specific flow
npm run codegen
```

## KPI Targets

| KPI | Good | Needs Work | Critical |
|-----|------|-----------|---------|
| Pass Rate | >95% | 80-95% | <80% |
| LCP | <2.5s | 2.5-4s | >4s |
| FCP | <1.8s | 1.8-3s | >3s |
| CLS | <0.1 | 0.1-0.25 | >0.25 |
| API p50 | <200ms | 200-500ms | >500ms |
| API p95 | <800ms | 800-2s | >2s |
| Health Latency | <500ms | 500ms-1s | >1s |

## AI Chat Commands

Once running, chat with KariosQA AI in the Insights tab:

- *"Why is the chat test failing?"*
- *"What are our worst KPI regressions?"*
- *"Run smoke tests"*
- *"Summarize the last run"*
- *"What should I fix first?"*

## Environment Variables

See `agent/.env.example` for all configuration options.

Key variables:
- `ANTHROPIC_API_KEY` — enables AI-powered analysis
- `FRONTEND_URL` — target frontend (default: http://localhost:3000)
- `BACKEND_URL` — target backend (default: http://localhost:8000)
- `KARIOSQA_PORT` — server port (default: 7474)
