"""
KariosQA — AI Analyzer
Uses Claude to analyze test failures, identify root causes,
and suggest actionable fixes.
"""

import os
import json
from typing import Optional

_ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "")
_OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY", "")
_OPENROUTER_API_KEY = os.environ.get("OPENROUTER_API_KEY", "")
_TOGETHER_API_KEY = os.environ.get("TOGETHER_API_KEY", "")

_OPENAI_MODEL = os.environ.get("OPENAI_MODEL", "gpt-4o")
_OPENROUTER_MODEL = os.environ.get("OPENROUTER_MODEL", "anthropic/claude-3.5-sonnet")
_TOGETHER_MODEL = os.environ.get("TOGETHER_MODEL", "meta-llama/Llama-3.3-70B-Instruct-Turbo")


def _get_active_provider() -> str:
    if _ANTHROPIC_API_KEY:
        return "anthropic"
    if _OPENAI_API_KEY:
        return "openai"
    if _OPENROUTER_API_KEY:
        return "openrouter"
    if _TOGETHER_API_KEY:
        return "together"
    return "none"


def _has_any_key() -> bool:
    return bool(_ANTHROPIC_API_KEY or _OPENAI_API_KEY or _OPENROUTER_API_KEY or _TOGETHER_API_KEY)


def _call_anthropic(system: str, prompt: str, max_tokens: int) -> str:
    from anthropic import Anthropic
    c = Anthropic(api_key=_ANTHROPIC_API_KEY)
    response = c.messages.create(
        model="claude-sonnet-4-6",
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": prompt}],
    )
    return response.content[0].text


def _call_openai_compat(base_url: str, api_key: str, model: str, system: str, prompt: str, max_tokens: int) -> str:
    from openai import OpenAI
    c = OpenAI(api_key=api_key, base_url=base_url)
    response = c.chat.completions.create(
        model=model,
        max_tokens=max_tokens,
        messages=[
            {"role": "system", "content": system},
            {"role": "user", "content": prompt},
        ],
    )
    return response.choices[0].message.content


def _call_llm(system: str, prompt: str, max_tokens: int = 1024) -> str:
    errors = []
    if _ANTHROPIC_API_KEY:
        try:
            return _call_anthropic(system, prompt, max_tokens)
        except Exception as e:
            errors.append(f"anthropic: {e}")
            print(f"LLM routing: Anthropic failed ({e}), trying OpenAI")
    if _OPENAI_API_KEY:
        try:
            return _call_openai_compat("https://api.openai.com/v1", _OPENAI_API_KEY, _OPENAI_MODEL, system, prompt, max_tokens)
        except Exception as e:
            errors.append(f"openai: {e}")
            print(f"LLM routing: OpenAI failed ({e}), trying OpenRouter")
    if _OPENROUTER_API_KEY:
        try:
            return _call_openai_compat("https://openrouter.ai/api/v1", _OPENROUTER_API_KEY, _OPENROUTER_MODEL, system, prompt, max_tokens)
        except Exception as e:
            errors.append(f"openrouter: {e}")
            print(f"LLM routing: OpenRouter failed ({e}), trying Together AI")
    if _TOGETHER_API_KEY:
        try:
            return _call_openai_compat("https://api.together.xyz/v1", _TOGETHER_API_KEY, _TOGETHER_MODEL, system, prompt, max_tokens)
        except Exception as e:
            errors.append(f"together: {e}")
            print(f"LLM routing: Together AI failed ({e})")
    raise RuntimeError(f"All LLM providers failed: {'; '.join(errors)}")

SYSTEM_PROMPT = """You are KariosQA's AI diagnostic engine — a senior QA engineer and software architect
embedded in the Karios AI quality system.

Karios AI is a sophisticated multi-agent AI platform with:
- React/TypeScript frontend (Vite, port 3000) with chat, workflows, agent builder
- FastAPI Python backend (port 8000) with Socket.IO, SQLAlchemy, 100+ services
- Features: chat, multi-agent workflows, web automation, knowledge base, billing

When analyzing test failures, be:
1. PRECISE — identify the exact failure mode (network, assertion, timing, etc.)
2. ACTIONABLE — provide specific code fixes, not vague suggestions
3. PRIORITIZED — distinguish critical failures from flaky tests
4. INSIGHTFUL — spot patterns across multiple failures

Always structure your response as JSON with these fields:
{
  "severity": "critical|high|medium|low",
  "root_cause": "concise root cause statement",
  "category": "network|ui|api|performance|data|config|flaky",
  "explanation": "technical explanation (2-3 sentences)",
  "fix_suggestion": "specific actionable fix",
  "code_hint": "optional: relevant code snippet or command",
  "related_tests": ["test names that might have the same root cause"],
  "prevention": "how to prevent this class of failure going forward"
}"""


async def analyze_failure(
    test_name: str,
    error_message: str,
    error_stack: str = "",
    suite_context: list[dict] = None,
) -> dict:
    """
    Analyze a single test failure using Claude.
    Returns structured insights including root cause and fix suggestions.
    """
    if not _has_any_key():
        return _fallback_analysis(error_message)

    context_str = ""
    if suite_context:
        other_failures = [
            f"- {t['test_name']}: {t.get('error_message', 'no error')[:100]}"
            for t in suite_context
            if t.get("test_name") != test_name and t.get("status") == "failed"
        ][:5]
        if other_failures:
            context_str = f"\n\nOther failing tests in this run:\n" + "\n".join(other_failures)

    prompt = f"""Analyze this failing test and provide diagnostic insights.

**Test:** {test_name}
**Error:** {error_message[:500] if error_message else 'No error message'}
**Stack Trace:**
```
{error_stack[:800] if error_stack else 'No stack trace'}
```
{context_str}

Provide your analysis as JSON."""

    try:
        text = _call_llm(SYSTEM_PROMPT, prompt, max_tokens=1024).strip()
        if "```json" in text:
            text = text.split("```json")[1].split("```")[0].strip()
        elif "```" in text:
            text = text.split("```")[1].split("```")[0].strip()
        return json.loads(text)
    except json.JSONDecodeError:
        return _fallback_analysis(error_message)
    except Exception as e:
        print(f"AI analysis error: {e}")
        return _fallback_analysis(error_message)


async def analyze_run_summary(
    run_stats: dict,
    failed_tests: list[dict],
    kpis: list[dict],
) -> dict:
    """
    Generate a high-level AI summary of an entire test run.
    Identifies systemic issues, trends, and priorities.
    """
    if not _has_any_key():
        return _fallback_run_summary(run_stats)

    pass_rate = (
        round(run_stats.get("passed", 0) / run_stats.get("total", 1) * 100, 1)
        if run_stats.get("total", 0) > 0
        else 0
    )

    kpi_summary = "\n".join(
        f"- {k['kpi_name']}: {k['value']}{k.get('unit', '')} (status: {k.get('status', 'unknown')})"
        for k in kpis[:10]
    )

    failed_summary = "\n".join(
        f"- [{t.get('project', 'default')}] {t.get('suite', '')}/{t.get('test_name', '')}: {t.get('error_message', 'no error')[:100]}"
        for t in failed_tests[:10]
    )

    prompt = f"""Analyze this KariosQA test run and provide a strategic summary.

**Run Statistics:**
- Total: {run_stats.get('total', 0)} tests
- Passed: {run_stats.get('passed', 0)} ({pass_rate}%)
- Failed: {run_stats.get('failed', 0)}
- Skipped: {run_stats.get('skipped', 0)}
- Duration: {run_stats.get('duration_ms', 0)}ms

**KPI Metrics:**
{kpi_summary or 'No KPIs captured'}

**Failed Tests:**
{failed_summary or 'No failures'}

Provide a strategic summary as JSON with:
{{
  "health_score": 0-100,
  "overall_status": "healthy|degraded|critical",
  "key_findings": ["finding 1", "finding 2", "finding 3"],
  "top_priority": "the single most important thing to fix",
  "systemic_issues": ["pattern 1", "pattern 2"],
  "kpi_alerts": ["any KPI violations"],
  "recommendations": ["rec 1", "rec 2"],
  "confidence": "high|medium|low"
}}"""

    try:
        text = _call_llm(SYSTEM_PROMPT, prompt, max_tokens=1500).strip()
        if "```json" in text:
            text = text.split("```json")[1].split("```")[0].strip()
        elif "```" in text:
            text = text.split("```")[1].split("```")[0].strip()
        return json.loads(text)
    except Exception as e:
        print(f"Run summary analysis error: {e}")
        return _fallback_run_summary(run_stats)


async def chat_with_qa(question: str, run_context: dict = None) -> str:
    """
    Interactive chat with the KariosQA AI assistant.
    Users can ask questions like "why is the chat test failing?" or "run smoke tests".
    """
    if not _has_any_key():
        provider_hint = "ANTHROPIC_API_KEY, OPENAI_API_KEY, OPENROUTER_API_KEY, or TOGETHER_API_KEY"
        return f"AI chat requires at least one LLM API key to be set ({provider_hint})."

    context = ""
    if run_context:
        context = f"""

Current run context:
- Run ID: {run_context.get('run_id')}
- Status: {run_context.get('status')}
- Pass rate: {run_context.get('pass_rate', 'unknown')}%
- Recent failures: {json.dumps(run_context.get('recent_failures', [])[:3], indent=2)}"""

    return _call_llm(SYSTEM_PROMPT + context, question, max_tokens=1024)


def _fallback_analysis(error_message: str) -> dict:
    error = error_message or ""
    category = "unknown"
    if "timeout" in error.lower():
        category = "timing"
    elif "network" in error.lower() or "connect" in error.lower() or "ECONNREFUSED" in error:
        category = "network"
    elif "expect" in error.lower() or "assertion" in error.lower():
        category = "assertion"
    elif "404" in error:
        category = "api"

    return {
        "severity": "medium",
        "root_cause": f"Test failure: {error[:100]}",
        "category": category,
        "explanation": "Set ANTHROPIC_API_KEY, OPENAI_API_KEY, OPENROUTER_API_KEY, or TOGETHER_API_KEY to enable AI-powered root cause analysis.",
        "fix_suggestion": "Check if the application is running and accessible.",
        "code_hint": None,
        "related_tests": [],
        "prevention": "Ensure CI environment matches local setup.",
    }


def _fallback_run_summary(run_stats: dict) -> dict:
    total = run_stats.get("total", 0)
    passed = run_stats.get("passed", 0)
    pass_rate = round(passed / total * 100, 1) if total > 0 else 0
    return {
        "health_score": int(pass_rate),
        "overall_status": "healthy" if pass_rate >= 95 else "degraded" if pass_rate >= 80 else "critical",
        "key_findings": [f"Pass rate: {pass_rate}%", f"Total tests: {total}"],
        "top_priority": "Set an LLM API key (ANTHROPIC_API_KEY, OPENAI_API_KEY, OPENROUTER_API_KEY, or TOGETHER_API_KEY) for AI-powered insights",
        "systemic_issues": [],
        "kpi_alerts": [],
        "recommendations": ["Enable AI analysis by setting ANTHROPIC_API_KEY, OPENAI_API_KEY, OPENROUTER_API_KEY, or TOGETHER_API_KEY"],
        "confidence": "low",
    }
