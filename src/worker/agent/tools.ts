import { z } from "zod";
import type { ComparisonInput, PeriodInput, Report } from "../../shared/analytics";
import type { AssistantScope, ToolActivity } from "../../shared/assistant";
import type { openAnalytics } from "../analytics";
import { parsePeriodText, periodText, resolveComparison, resolvePeriod, validateDate } from "../analytics/periods";
import * as render from "./evidence";
import type { Evidence } from "./evidence";
import { AskFailure, utf8Bytes } from "./limits";

export type Analytics = Awaited<ReturnType<typeof openAnalytics>>;
export type Dimensions = Awaited<ReturnType<Analytics["dimensions"]>>;
type Args = Record<string, string | number>;
type ArgumentObject = Record<string, string | number | undefined>;
export type ToolResult = { activity: ToolActivity; evidence: Evidence; contextCustomerId?: string; note?: string };

const period = z.string().max(24);
const date = z.string().length(10).optional();
const id = z.string().max(50).regex(/^[a-z0-9][a-z0-9-]*$/).optional();
const periods = z.strictObject({ period });
const comparePeriods = z.strictObject({ period, comparison: z.string().max(24).default("previous") });
const invoiceList = z.strictObject({ asOf: date, customerId: id, limit: z.number().int().min(1).max(50).default(10) });
const asComparison = (value: string): ComparisonInput => value === "previous" || value === "year-over-year" ? value : parsePeriodText(value);

type Normalized = { args: Args; period?: PeriodInput; comparison?: ComparisonInput; scope: AssistantScope; key: string };
function normalize(name: string, values: ArgumentObject, analytics: Analytics, dimensions: Dimensions): Normalized {
  const args: Args = {};
  for (const [key, value] of Object.entries(values)) if (value !== undefined) args[key] = value;
  const { reportingDate } = analytics.dataset;
  const input = typeof values.period === "string" ? parsePeriodText(values.period) : undefined;
  const resolved = input ? resolvePeriod(input, reportingDate) : undefined;
  if (resolved) args.period = periodText(resolved);
  const comparison = typeof values.comparison === "string" ? asComparison(values.comparison) : undefined;
  const baseline = comparison && resolved ? resolveComparison(resolved, comparison, reportingDate).baseline : undefined;
  if (baseline && typeof comparison !== "string") args.comparison = periodText(baseline);
  if (name.endsWith("_invoices") || name === "get_receivables_aging") {
    args.asOf = validateDate(typeof values.asOf === "string" ? values.asOf : reportingDate, "asOf");
  }
  for (const [key, entries] of [
    ["customerId", dimensions.customers], ["serviceLineId", dimensions.serviceLines], ["categoryId", dimensions.expenseCategories],
  ] as const) {
    if (typeof args[key] === "string" && !entries.some(({ id }) => id === args[key])) throw new AskFailure("tool_rejected");
  }
  if (name === "get_customer_revenue" && args.customerId) args.limit = 1;
  const canonical = {
    ...args, ...(resolved && { period: [resolved.start, resolved.end] }),
    ...(baseline && { comparison: [baseline.start, baseline.end] }),
  };
  const scope: AssistantScope = { period: resolved, baseline };
  for (const key of ["asOf", "customerId", "serviceLineId", "categoryId"] as const) {
    if (typeof args[key] === "string") scope[key] = args[key];
  }
  if (typeof args.topN === "number") scope.topN = args.topN;
  return { args, period: input, comparison, scope, key: JSON.stringify([name, canonical]) };
}

function tool<T extends z.ZodType<ArgumentObject>, Data>(
  description: string, schema: T,
  run: (analytics: Analytics, args: z.output<T>, intervals: Normalized) => Promise<Report<AssistantScope, Data>>,
  project: (out: Evidence, data: Data) => void,
  extras?: (data: Data) => Pick<ToolResult, "contextCustomerId" | "note">,
) {
  const generated = z.toJSONSchema(schema, { target: "draft-7", io: "input" });
  delete generated.$schema;
  return {
    description, parameters: generated,
    prepare(name: string, value: unknown, analytics: Analytics, dimensions: Dimensions) {
      const validated = schema.safeParse(value);
      if (!validated.success) throw new AskFailure("tool_rejected");
      let intervals: Normalized;
      try {
        intervals = normalize(name, validated.data, analytics, dimensions);
      } catch {
        throw new AskFailure("tool_rejected");
      }
      return {
        name,
        key: intervals.key,
        args: intervals.args,
        scope: intervals.scope,
        async execute(id: string): Promise<ToolResult> {
          const started = performance.now();
          const report = await run(analytics, validated.data, intervals);
          const evidence = render.evidence(id);
          if (report.status === "available") project(evidence, report.data);
          return {
            activity: {
              id, name, args: intervals.args, scope: report.scope, status: report.status,
              sources: report.provenance.sources, calculations: report.provenance.calculations,
              limitations: report.provenance.limitations, elapsedMs: Math.round(performance.now() - started),
            },
            evidence, ...(report.status === "available" ? extras?.(report.data) : { note: "outside_coverage" }),
          };
        },
      };
    },
  };
}

// Period and comparison are present for tools with the corresponding required schema.
const registry = {
  get_financial_summary: tool("Company-wide accrual revenue, expenses, operating profit and margin.", periods,
    (a, _args, scope) => a.summary(scope.period!), render.financialSummary),
  get_profit_and_loss: tool("Company P&L by service and expense line; optional monthly grouping.", periods.extend({ groupBy: z.literal("month").optional() }),
    (a, args, scope) => a.pnl(scope.period!, args.groupBy), render.pnl),
  get_revenue_trend: tool("Monthly invoiced revenue, optionally filtered by serviceLineId.", periods.extend({ serviceLineId: id }),
    (a, args, scope) => a.revenueTrend(scope.period!, args.serviceLineId), render.revenueTrend),
  get_expense_breakdown: tool("Expenses by category, optionally filtered by categoryId; shares use company expenses.", periods.extend({ categoryId: id }),
    (a, args, scope) => a.expenseBreakdown(scope.period!, args.categoryId), render.expenses),
  compare_financial_periods: tool("Company period changes. comparison is previous, year-over-year, or an explicit period.", comparePeriods,
    (a, _args, scope) => a.compare(scope.period!, scope.comparison), render.comparison,
    (data) => ({ note: data.baselineUnavailable ?? data.warning ?? undefined })),
  analyze_profit_drivers: tool("Reconciled contributions by revenue service line and expense category. Measures ledger changes.", comparePeriods,
    (a, _args, scope) => a.profitDrivers(scope.period!, scope.comparison), render.drivers,
    (data) => ({ note: data.warning ?? undefined })),
  get_customer_revenue: tool("Rank customer invoiced revenue or look up one customer. Optional service filter; limit defaults to 10.",
    periods.extend({ customerId: id, serviceLineId: id, limit: z.number().int().min(1).max(20).default(10) }),
    (a, args, scope) => a.customerRevenue(scope.period!, { ...args, limit: Number(scope.args.limit) }), render.customerRanking,
    (data) => ({ contextCustomerId: data.customers.length === 1 ? data.customers[0].id : undefined })),
  get_revenue_concentration: tool("Largest customer and top-N share of all company invoiced revenue.",
    periods.extend({ topN: z.number().int().min(1).max(20).default(5) }),
    (a, args, scope) => a.concentration(scope.period!, args.topN), render.concentration,
    (data) => ({ contextCustomerId: data.topCustomer?.id })),
  get_outstanding_invoices: tool("Open invoices including current and overdue; totals cover every matching invoice.", invoiceList,
    (a, args, scope) => a.receivables({ ...args, asOf: String(scope.args.asOf), list: "open" }), render.receivables),
  get_overdue_invoices: tool("Overdue invoice detail, full outstanding and overdue totals. Due today is current.", invoiceList,
    (a, args, scope) => a.receivables({ ...args, asOf: String(scope.args.asOf), list: "overdue" }), render.receivables),
  get_receivables_aging: tool("Total open and overdue balances across five aging buckets. As-of defaults to the demo reporting date.",
    z.strictObject({ asOf: date, customerId: id }),
    (a, args, scope) => a.receivables({ ...args, asOf: String(scope.args.asOf) }), render.receivables),
  compare_budget_vs_actual: tool("Company and category budget variances. Budget comparisons require whole calendar months.", periods,
    (a, _args, scope) => a.budgetVariance(scope.period!), render.budgets,
    (data) => ({ note: data.operatingProfit.reason ?? undefined })),
  get_operating_margin_trend: tool("Monthly company operating profit and margin, with explicit missing ratios.", periods,
    (a, _args, scope) => a.marginTrend(scope.period!), render.monthly),
};

export type ToolName = keyof typeof registry;
export const toolDefinitions = (Object.keys(registry) as ToolName[]).map((name) => ({
  type: "function" as const,
  function: { name, description: registry[name].description, parameters: registry[name].parameters },
}));

export function prepareTool(call: { name: string; arguments: string }, analytics: Analytics, dimensions: Dimensions) {
  if (!Object.hasOwn(registry, call.name) || utf8Bytes(call.arguments) > 1024) throw new AskFailure("tool_rejected");
  let value: unknown;
  try { value = JSON.parse(call.arguments); } catch { throw new AskFailure("tool_rejected"); }
  return registry[call.name as ToolName].prepare(call.name, value, analytics, dimensions);
}
