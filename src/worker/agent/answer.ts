import { z } from "zod";
import type { Dataset } from "../../shared/analytics";
import type { AskAnswer, AskTelemetry, AssistantMetric, AssistantScope, Clarification, SynthesisIssue, Unsupported } from "../../shared/assistant";
import { AskFailure } from "./limits";
import { compatibleNeeds, domainLabel, matchesScope, scopeConfirmed, scopedResults, selectEvidence } from "./presentation";
import type { ReportIntent } from "./presentation";
import type { ToolResult } from "./tools";

const clarifications = {
  period: "Which reporting period should I use? You can specify a month, quarter, year, or date range.",
  metric: "Which financial measure should I use, such as invoiced revenue, expenses, operating profit, or receivables?",
  customer: "Which customer should I use?",
  baseline: "Which baseline should I compare against, such as the preceding period or the same period a year earlier?",
} satisfies Record<Clarification, string>;
const unsupported = {
  scoped_profitability: "The ledger supports revenue by customer and service line. Operating profit is available company-wide because costs are not allocated to individual customers or services.",
  cash: "The ledger can report invoiced revenue and allocated receivables. Cash balances and cash flow are outside its coverage.",
  statutory_profit: "I can report operating profit. Statutory net profit requires tax, financing, and other adjustments outside this ledger.",
  causation: "The ledger can quantify revenue and expense contributions to a change in operating profit. Establishing business causes requires separate evidence.",
  unauthorized: "This assistant can only use read-only tools for the synthetic FinSight ledger.",
  outside_analytics: "That analysis is outside the available ledger tools. I can help with revenue, expenses, budgets, operating profit, or receivables.",
} satisfies Record<Unsupported, string>;
const missing = new Map([
  ["outside_coverage", "Part of the requested scope falls outside the available ledger dates."],
  ["partial_calendar_month", "Budget comparison requires complete calendar months."],
  ["missing_budget_rows", "Budget rows are missing for the requested scope."],
  ["non_positive_denominator", "This ratio requires a positive denominator."],
  ["unequal_period_lengths", "The reporting periods have different lengths."],
]);

const ref = z.string().regex(/^t[1-4]\.[a-z0-9-]{1,40}$/);
const selection = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("answered"), facts: z.array(ref).min(1).max(8).optional(),
    tables: z.array(ref).max(2).optional(), charts: z.array(ref).max(2).optional() }),
  z.strictObject({ status: z.literal("clarification"), reason: z.enum(Object.keys(clarifications) as Clarification[]) }),
  z.strictObject({ status: z.literal("unsupported"), reason: z.enum(Object.keys(unsupported) as Unsupported[]) }),
]);

const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

function phrase(metric: AssistantMetric, scope: AssistantScope) {
  const date = scope.asOf ? `as of ${scope.asOf}` : scope.period ? `${scope.period.start} to ${scope.period.end}` : "";
  const interval = [date, scope.baseline && `baseline ${scope.baseline.start} to ${scope.baseline.end}`].filter(Boolean).join("; ");
  const value = metric.value === null ? missing.get(metric.reason ?? "") ?? "Unavailable for this scope."
    : metric.unit === "pence" ? currency.format(metric.value / 100)
      : metric.unit === "basis_points" ? `${number.format(metric.value / 100)}%`
        : metric.unit === "percentage_point_basis_points" ? `${number.format(metric.value / 100)} percentage points`
          : number.format(metric.value);
  return `${metric.label}${interval ? ` (${interval})` : ""} · ${value}`;
}

function pick<T extends { id: string }>(ids: string[], values: T[]) {
  if (new Set(ids).size !== ids.length) return;
  const byId = new Map(values.map((value) => [value.id, value]));
  const selected = ids.flatMap((id) => byId.get(id) ?? []);
  if (selected.length === ids.length) return selected;
}

function merge<T extends { id: string }>(requested: T[], optional: T[], limit: number) {
  const requiredIds = new Set(requested.map(({ id }) => id));
  const ordered = new Map([...optional, ...requested].map((value) => [value.id, value]));
  let remaining = limit - requiredIds.size;
  return [...ordered.values()].filter(({ id }) => requiredIds.has(id) || remaining-- > 0).slice(0, limit);
}

type PartialReason = Extract<AskAnswer, { status: "partial" }>["reason"];
type Fallback = "turn_limit" | "deterministic" | "provider_interrupted";

export function compose(
  dataset: Dataset, results: ToolResult[], telemetry: AskTelemetry,
  json?: string, fallback?: Fallback, intent?: ReportIntent,
): AskAnswer;
export function compose(
  dataset: Dataset, results: ToolResult[], telemetry: AskTelemetry,
  json: undefined, fallback: "if_covered", intent: ReportIntent,
): AskAnswer | undefined;
export function compose(
  dataset: Dataset, results: ToolResult[], telemetry: AskTelemetry,
  json?: string, fallback?: Fallback | "if_covered", intent?: ReportIntent,
): AskAnswer | undefined {
  const tools = results.map(({ activity, note }) => ({ ...activity, note }));
  const base = { dataset, tools, telemetry, metrics: [], charts: [], tables: [], findings: [], followUps: [] };
  const needs = intent?.needs ?? [];
  const limited = intent?.scopedProfitability;
  const relevant = scopedResults(intent, results);
  const coverage = needs.map((need) => ({ need, ...selectEvidence(need, relevant) }));
  const facts = relevant.flatMap((result) => result.evidence.facts);
  const tables = relevant.flatMap((result) => result.evidence.tables);
  const charts = relevant.flatMap((result) => result.evidence.charts);
  const issues = new Set<SynthesisIssue>();
  const record = (issue: SynthesisIssue) => { issues.add(issue); };
  const commitIssues = () => {
    const target = telemetry.diagnostics?.synthesisIssues;
    if (target) for (const issue of issues) if (!target.includes(issue)) target.push(issue);
  };
  const scopeByRun = new Map(tools.map((tool) => [tool.id, tool.scope]));
  const missingNeeds = [...new Set(coverage.filter(({ complete }) => !complete).map(({ need }) => domainLabel(need)))];
  const render = (metrics: AssistantMetric[], selectedCharts: typeof charts, selectedTables: typeof tables, reason?: PartialReason): AskAnswer => {
    const findings = metrics.map((metric) => ({ metricId: metric.id, text: phrase(metric, scopeByRun.get(metric.toolRunId)!) }));
    const detail = findings[0]?.text ?? "The requested report could not be assembled from verified ledger results.";
    const caveats = [...new Set(relevant.flatMap(({ note }) => note && missing.has(note) ? [missing.get(note)] : []))];
    if (missingNeeds.length && reason) caveats.push("Incomplete evidence for " + missingNeeds.join(", ") + ".");
    if (limited) caveats.push(unsupported.scoped_profitability);
    if (reason === "provider_interrupted") caveats.push("The inference provider stopped before the requested analysis could be completed.");
    const summary = [detail, ...caveats.filter((note) => note && !detail.includes(note))].join(" ");
    const rendered = {
      ...base, summary, findings, metrics, charts: selectedCharts, tables: selectedTables,
      followUps: metrics.length ? ["How does that compare with the previous period?", "Show me the monthly breakdown."] : [],
    };
    return reason ? { ...rendered, status: "partial", reason } : { ...rendered, status: "answered" };
  };

  if (limited) {
    record("unsupported_capability");
    if (!needs.length) {
      commitIssues();
      if (telemetry.diagnostics) telemetry.diagnostics.completion = "direct";
      return { ...base, status: "unsupported", reason: "scoped_profitability", summary: unsupported.scoped_profitability };
    }
  }
  if (results.some(({ activity }) => {
    const compatible = compatibleNeeds(intent, activity);
    return compatible.length > 0 && compatible.every((need) => !matchesScope(need, activity.scope));
  })) record("scope_mismatch");

  let chosenFacts: typeof facts | undefined;
  let chosenCharts: typeof charts | undefined;
  let chosenTables: typeof tables | undefined;
  let validSelection = false;
  let numericClaim = false;
  if (!fallback) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json ?? "");
    } catch {
      record("invalid_json");
    }
    const selected = selection.safeParse(parsed);
    if (selected.success) {
      const plan = selected.data;
      if (plan.status === "clarification" && (!limited || !results.length)) {
        commitIssues();
        if (telemetry.diagnostics) telemetry.diagnostics.completion = telemetry.providerCalls ? "provider_final" : "direct";
        return { ...base, status: plan.status, reason: plan.reason, summary: clarifications[plan.reason] };
      }
      if (plan.status === "unsupported" && !limited) {
        commitIssues();
        if (telemetry.diagnostics) telemetry.diagnostics.completion = "provider_final";
        return { ...base, status: plan.status, reason: plan.reason, summary: unsupported[plan.reason] };
      }
      if (plan.status === "answered") {
        chosenFacts = pick(plan.facts ?? [], facts);
        chosenCharts = pick(plan.charts ?? [], charts);
        chosenTables = pick(plan.tables ?? [], tables);
        validSelection = !!chosenFacts && !!chosenCharts && !!chosenTables;
        if (!validSelection) record("invalid_reference");
      }
    } else if (parsed !== undefined) {
      record("invalid_plan");
      const shape = typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : {};
      const unknownFields = selected.error.issues.flatMap((issue) => issue.code === "unrecognized_keys" ? issue.keys : []);
      numericClaim = unknownFields.some((key) => typeof shape[key] === "number");
      if (telemetry.diagnostics) telemetry.diagnostics.schemaFailure = unknownFields.length ? "unexpected_fields" :
        shape.status === "answered" ? "invalid_selectors" :
          shape.status === "clarification" || shape.status === "unsupported" ? "invalid_reason" : "invalid_status";
    }
  }

  if (!results.length && !limited) {
    if (fallback === "if_covered") return;
    if (missingNeeds.length) record("missing_report_evidence");
    record("no_evidence");
    commitIssues();
    throw new AskFailure(fallback === "turn_limit" ? "turn_limit" : "invalid_synthesis");
  }
  const required = coverage.flatMap(({ need, facts }) => {
    // A general query with no confirmed date can keep a valid selection of unavailable measures.
    return (facts ?? []).filter((fact) => fact.value !== null || scopeConfirmed(need) ||
      !chosenFacts?.some((selected) => selected.value === null && selected.reason === fact.reason));
  });
  const requiredCharts = !needs.length && intent?.chart ? relevant.flatMap(({ evidence }) => evidence.charts.slice(0, 1)) :
    coverage.flatMap(({ chart }) => chart ?? []);
  const requiredTables = !needs.length && intent?.table ? relevant.flatMap(({ evidence }) => evidence.tables.slice(0, 1)) :
    coverage.flatMap(({ table }) => table ?? []);
  const displayLimited = new Set(required.map(({ id }) => id)).size > 8 ||
    new Set(requiredCharts.map(({ id }) => id)).size > 4 || new Set(requiredTables.map(({ id }) => id)).size > 4;
  const genericMissingVisual = !needs.length && ((intent?.table && !requiredTables.length) || (intent?.chart && !requiredCharts.length));
  const complete = coverage.length > 0 && coverage.every(({ complete }) => complete) && !intent?.unresolved;
  const scopedFallback = complete && needs.every(scopeConfirmed) && !intent?.needsDetailSelection && !numericClaim;
  if (missingNeeds.length || genericMissingVisual || (intent?.unresolved && needs.length)) record("missing_report_evidence");

  const preliminary = relevant.flatMap((result) => result.evidence.facts.slice(0, 3)).slice(0, 8);
  const optional = limited ? [] : chosenFacts?.length ? chosenFacts : required.length ? [] : preliminary;
  const metrics = merge(required, optional, 8);
  const unavailable = coverage.some((entry) => entry.unavailable) ||
    metrics.some(({ value }) => value === null) ||
    (!coverage.length && relevant.length > 0 && relevant.every(({ activity }) => activity.status === "unavailable"));
  const selectedDetail = !intent?.needsDetailSelection || !!(chosenFacts?.length || chosenTables?.length || chosenCharts?.length);
  const eligible = !needs.length ? validSelection && facts.length > 0 && !genericMissingVisual
    : complete && ((validSelection && selectedDetail) || scopedFallback);
  if (fallback === "if_covered" && (!scopedFallback || unavailable || displayLimited)) return;
  commitIssues();
  if (telemetry.diagnostics) telemetry.diagnostics.completion = fallback === "if_covered" ? "early"
    : fallback === "deterministic" ? "direct" : validSelection ? "provider_final" : "deterministic_recovery";
  const reason = limited ? "unsupported_capability" : unavailable ? "unavailable_data" : (fallback === "turn_limit" || displayLimited) ? "turn_limit"
    : !eligible ? fallback === "provider_interrupted" ? fallback : "invalid_synthesis" : undefined;
  return render(metrics, merge(requiredCharts, limited ? [] : chosenCharts ?? [], 4),
    merge(requiredTables, limited ? [] : chosenTables ?? [], 4), reason);
}

/** Verify structural invariants at the API boundary before data leaves the Worker. */
export function validateAnswer(answer: AskAnswer) {
  const runIds = new Set(answer.tools.map(({ id }) => id));
  const metricIds = new Set(answer.metrics.map(({ id }) => id));
  if (metricIds.size !== answer.metrics.length ||
      answer.metrics.some((item) => !runIds.has(item.toolRunId) ||
        (item.value === null ? !item.reason : !Number.isSafeInteger(item.value))) ||
      answer.findings.some((item) => !metricIds.has(item.metricId)) ||
      answer.tables.some((table) => !runIds.has(table.toolRunId) || table.rows.some((row) =>
        row.length !== table.columns.length || row.some((cell) => typeof cell === "number" && !Number.isSafeInteger(cell)))) ||
      answer.charts.some((chart) => !runIds.has(chart.toolRunId) || chart.series.some((series) =>
        series.values.length !== chart.categories.length || series.values.some((value) => value !== null && !Number.isSafeInteger(value))))) {
    throw new AskFailure("analysis_failed");
  }
  return answer;
}
