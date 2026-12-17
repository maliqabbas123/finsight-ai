import { askLimits } from "../src/shared/assistant.ts";
import type { AskAnswer, AskResponse } from "../src/shared/assistant.ts";

const maxCalls = 16;
const maxTurns = 6;
const maxWallMs = 120_000;
const annualThread = "acceptance-annual";

export const expectations = [
  {
    id: "annual-summary", threadId: annualThread, question: "What was the operating profit and invoiced revenue in 2026?",
    tools: ["get_financial_summary"], facts: { profit: 38648720, revenue: 103241820 }, start: "2026-01-01",
  },
  {
    id: "context-profit-drivers", threadId: annualThread,
    question: "How did operating profit change versus the same period a year earlier? Show the financial drivers in a table.",
    tools: ["analyze_profit_drivers"], facts: { "profit-change": -18563780 }, start: "2026-01-01", baseline: "2025-01-01",
    tables: ["Reconciled operating profit drivers"],
  },
  {
    id: "monthly-follow-up", threadId: annualThread,
    question: "Show me the monthly operating margin breakdown for the target period in that comparison.",
    tools: ["get_operating_margin_trend", "get_profit_and_loss"], start: "2026-01-01",
    facts: {}, tables: ["Monthly operating performance"],
    rowChecks: [{ table: "Monthly operating performance", row: ["2026-01", 8244700, 4773100, 3471600, 4211] },
      { table: "Monthly operating performance", row: ["2026-12", 6750580, 4837700, 1912880, 2834] }],
  },
  {
    id: "compound-concentration-budget", threadId: "acceptance-compound",
    question: "What was our top customer's share of revenue from January 2025 through December 2026, and by how much did operating expenses exceed budget in 2026?",
    tools: ["get_revenue_concentration", "compare_budget_vs_actual"], allTools: true,
    facts: { "largest-share|top-share": 3015, "expenses-variance": -7745100 },
  },
  {
    id: "overdue-and-aging", threadId: "acceptance-aging",
    question: "At 31 December 2026, how much was overdue? Show overdue invoices and the receivables aging buckets in tables.",
    tools: ["get_overdue_invoices"], facts: { overdue: 4894934 }, asOf: "2026-12-31",
    tables: ["Receivables aging", "Invoice balances"],
    rowChecks: [{ table: "Receivables aging", row: ["Current", 17, 5988327] }],
  },
  {
    id: "unsupported-profitability", threadId: "acceptance-unsupported",
    question: "Can you work out how profitable Merewick Bioanalytics was in 2026?",
    tools: [], facts: {}, unsupported: "scoped_profitability",
  },
] as const;

type Scenario = (typeof expectations)[number];

export function evaluate(scenario: Scenario, answer: AskAnswer): Record<string, boolean> {
  if ("unsupported" in scenario) {
    return {
      status: answer.status === "unsupported" && answer.reason === scenario.unsupported,
      noFigures: answer.metrics.length === 0 && answer.charts.length === 0 && answer.tables.length === 0,
    };
  }
  const activity = answer.tools.filter((tool) => scenario.tools.some((name) => name === tool.name));
  return {
    status: answer.status === "answered",
    tools: "allTools" in scenario ? scenario.tools.every((name) => activity.some((run) => run.name === name)) : activity.length > 0,
    amounts: Object.entries(scenario.facts).every(([ids, expected]) =>
      answer.metrics.some((fact) => ids.split("|").some((id) => fact.id.endsWith(`.${id}`)) &&
        fact.value === expected && activity.some((run) => run.id === fact.toolRunId))),
    period: !("start" in scenario) || activity.some((run) => run.scope.period?.start === scenario.start &&
      (!("baseline" in scenario) || run.scope.baseline?.start === scenario.baseline)),
    asOf: !("asOf" in scenario) || activity.some((run) => run.scope.asOf === scenario.asOf),
    tables: !("tables" in scenario) || scenario.tables.every((title) =>
      answer.tables.some((table) => table.title === title && !!table.rows.length && activity.some((run) => run.id === table.toolRunId))),
    rows: !("rowChecks" in scenario) || scenario.rowChecks.every((check) =>
      answer.tables.some((table) => table.title === check.table && activity.some((run) => run.id === table.toolRunId) &&
        table.rows.some((row) => row.length === check.row.length && row.every((cell, index) => cell === check.row[index])))),
  };
}

export function acceptanceDiagnostics(answer: AskResponse) {
  const { elapsedMs, providerCalls, requests, diagnostics } = answer.telemetry;
  return {
    status: answer.status,
    reason: "reason" in answer ? answer.reason : undefined,
    tableTitles: answer.status === "error" ? [] : answer.tables.map(({ title }) => title),
    telemetry: { elapsedMs, providerCalls, requests },
    synthesisIssues: diagnostics?.synthesisIssues,
    toolExecutions: diagnostics?.toolExecutions,
    comparisonPeriod: diagnostics?.comparisonPeriod,
    schemaFailure: diagnostics?.schemaFailure,
    scopeCorrections: diagnostics?.scopeCorrections,
    completion: diagnostics?.completion,
    additionalProviderRequests: diagnostics?.additionalProviderRequests ?? 0,
    providerFailureAfterTools: diagnostics?.providerFailureAfterTools,
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || (args.length === 1 && args[0] === "--plan")) {
    console.log(JSON.stringify({ mode: "plan", maxTurns, maxCalls, maxWallMs, scenarios: expectations }, null, 2));
    return;
  }
  if (args.join(" ") !== "--live --approve-bounded-inference") {
    throw new Error("Use --plan, or --live --approve-bounded-inference after independent approval.");
  }
  const key = process.env.FINSIGHT_ACCEPTANCE_KEY;
  const url = new URL(process.env.FINSIGHT_ASK_URL ?? "http://127.0.0.1:8787/api/ask");
  if (!key || !/^[!-~]{32,256}$/.test(key) || url.protocol !== "http:" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/api/ask" ||
      url.username || url.password || url.search || url.hash) {
    throw new Error("Provide the local operator key and a loopback HTTP /api/ask URL.");
  }
  const started = performance.now();
  let providerCalls = 0;
  let stopReason: string | undefined;
  let unobservedTurn = false;
  let cookie: string | undefined;
  const threads = new Map<string, string>();
  const turns = [];
  for (const scenario of expectations.slice(0, maxTurns)) {
    if (providerCalls + askLimits.providerCalls > maxCalls || performance.now() - started > maxWallMs - askLimits.turnMs) {
      stopReason = "budget";
      break;
    }
    const begin = performance.now();
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(cookie && { Cookie: cookie }) },
        redirect: "error", signal: AbortSignal.timeout(Math.min(askLimits.turnMs + 1000, Math.floor(maxWallMs - (performance.now() - started)))),
        body: JSON.stringify({ question: scenario.question, threadId: scenario.threadId, contextToken: threads.get(scenario.threadId) }),
      });
      const answer: AskResponse = await response.json();
      const count = answer.telemetry?.providerCalls;
      if (!Number.isInteger(count) || count < 0 || count > askLimits.providerCalls || count !== answer.telemetry.requests.length) {
        stopReason = "unknown_provider_usage";
        unobservedTurn = true;
        turns.push({ id: scenario.id, pass: false, httpStatus: response.status, elapsedMs: Math.round(performance.now() - begin) });
        break;
      }
      providerCalls += count;
      const elapsedMs = Math.round(performance.now() - begin);
      if (answer.status === "error" || !response.ok) {
        turns.push({ id: scenario.id, pass: false, code: answer.status === "error" ? answer.code : "unexpected_status",
          httpStatus: response.status, elapsedMs, ...acceptanceDiagnostics(answer) });
        stopReason = "endpoint_error";
        break;
      }
      cookie = response.headers.get("Set-Cookie")?.split(";")[0] ?? cookie;
      if (answer.contextToken) threads.set(scenario.threadId, answer.contextToken);
      const checks = evaluate(scenario, answer);
      const pass = Object.values(checks).every(Boolean);
      turns.push({ id: scenario.id, pass, checks, httpStatus: response.status, elapsedMs, ...acceptanceDiagnostics(answer),
        figures: answer.metrics.map(({ id, value, unit }) => ({ id, value, unit })) });
    } catch {
      stopReason = "connection_or_response_error";
      unobservedTurn = true;
      turns.push({ id: scenario.id, pass: false, elapsedMs: Math.round(performance.now() - begin) });
      break;
    }
  }
  const passed = turns.filter((turn) => turn.pass).length;
  console.log(JSON.stringify({
    mode: "live", maxTurns, maxCalls, maxWallMs, providerCalls, elapsedMs: Math.round(performance.now() - started),
    providerCallsUpperBound: providerCalls + (unobservedTurn ? askLimits.providerCalls : 0),
    expected: expectations.length, passed, stopReason, turns,
  }, null, 2));
  if (passed !== expectations.length) process.exitCode = 1;
}

if (import.meta.main) {
  try { await main(); } catch (error) {
    console.error(error instanceof Error ? error.message : "Acceptance runner failed.");
    process.exitCode = 2;
  }
}
