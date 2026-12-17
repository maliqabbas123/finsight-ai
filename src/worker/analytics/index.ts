import { accountingLimitations, operatingMetrics } from "../../shared/analytics";
import type {
  AgingBucket, BreakdownLine, ComparisonInput, Concentration, Dataset, OpenInvoice, OverviewData, OverviewInput, OverviewReport,
  Period, PeriodInput, Receivables, RevenueRanking, SourceEntity,
} from "../../shared/analytics";
import { demo } from "../../shared/demo";
import { byId, contributions, financialComparison, ratio, reconcileBridge, safeInteger, sum } from "./calculations";
import { budgetPerformance, monthlyPerformance, monthlyRevenue, profitAndLoss } from "./flows";
import type { BudgetRow, FlowRow } from "./flows";
import { AnalyticsInputError, monthBuckets, resolveComparison, resolvePeriod, validateDate, validateId, validateLimit, withinCoverage } from "./periods";
import { agingSql, budgetsSql, expenseLinesSql, openInvoicesSql, rankingSql, readySnapshotSql, receiptsSql, revenueLinesSql } from "./queries";

export class DatasetUnavailableError extends Error {
  readonly name = "DatasetUnavailableError";
}

const revenueSources = ["sales_invoices", "invoice_line_items", "service_lines"] as const;
const expenseSources = ["expenses", "expense_categories"] as const;
const operatingSources = [...revenueSources, ...expenseSources] as const;
const receivableSources = ["sales_invoices", "invoice_line_items", "payments", "payment_allocations", "customers"] as const;
const budgetSources = [...operatingSources, "monthly_revenue_budgets", "monthly_expense_budgets"] as const;
const operatingFormulas = Object.values(operatingMetrics).map((definition) => definition.formula);
const budgetFormula = [
  "Revenue and operating profit favorability are actual minus budget. Expense favorability is budget minus actual.",
  "Relative variance divides favorable pence by a positive budget. Budget comparisons require every selected month to be complete.",
];
const receivableFormula = [
  "Outstanding is invoice face value less payments allocated on or before the as-of date.",
  "Overdue requires a positive open balance and a due date before the as-of date.",
];

type AgingRow = Pick<AgingBucket, "count" | "balancePence"> & { bucket: number };
const agingBuckets = [
  { id: "current", label: "Current" }, { id: "1-30", label: "1–30 days" }, { id: "31-60", label: "31–60 days" },
  { id: "61-90", label: "61–90 days" }, { id: "91+", label: "91+ days" },
] as const;

type RankingOptions = { limit?: number; customerId?: string; serviceLineId?: string };
type ReceivableOptions = { asOf?: string; customerId?: string; list?: "open" | "overdue"; limit?: number };
type Params = Array<string | number | null>;
type Snapshot = Pick<Dataset, "version" | "digest" | "coverageStart" | "coverageEnd" | "reportingDate">;

export async function getReadyDataset(db: D1Database): Promise<Dataset> {
  let snapshot: Snapshot | null;
  try {
    snapshot = await db.prepare(readySnapshotSql).first<Snapshot>();
  } catch {
    throw new DatasetUnavailableError("The financial dataset is not accessible.");
  }
  if (!snapshot) throw new DatasetUnavailableError("The financial dataset is not published.");
  return { company: demo.company, synthetic: demo.synthetic, ...snapshot };
}

/** Open once per Overview request or future assistant turn. All queries are read-only. */
export async function openAnalytics(db: D1Database) {
  const dataset = await getReadyDataset(db);
  const resolve = (input: PeriodInput) => resolvePeriod(input, dataset.reportingDate);
  const covered = (period: Period) => withinCoverage(period.start, period.end, dataset);
  const scopeDate = (date = dataset.reportingDate) => validateDate(date, "asOf");
  const prepare = (sql: string, params: Params) => db.prepare(sql).bind(...params);
  const rows = async <T>(sql: string, params: Params) => (await prepare(sql, params).all<T>()).results;

  function report<Scope>(scope: Scope, sources: readonly SourceEntity[], calculations: readonly string[] = []) {
    const base = {
      scope, provenance: { dataset, sources, calculations, limitations: accountingLimitations },
      currency: demo.currency, monetaryUnit: "pence" as const,
    };
    return {
      available: <Data>(data: Data) => ({ ...base, status: "available" as const, data }),
      unavailable: () => ({ ...base, status: "unavailable" as const, reason: "outside_coverage" as const }),
    };
  }

  async function loadPnl(period: Period, monthly = false) {
    const params = [period.start, period.endExclusive, Number(monthly)];
    const [revenue, expenses] = await db.batch<FlowRow>([
      prepare(revenueLinesSql, [...params, null]),
      prepare(expenseLinesSql, params),
    ]);
    return profitAndLoss(period, revenue.results, expenses.results, monthly);
  }

  function expensesWithShares(lines: BreakdownLine[]) {
    const total = sum(lines.map((line) => line.amountPence));
    return lines.map(({ id, label, amountPence }) => ({ id, label, amountPence, share: ratio(amountPence, total) }))
      .sort((a, b) => b.amountPence - a.amountPence || byId(a, b));
  }

  async function assertCustomer(customerId: string | undefined) {
    if (customerId !== undefined && !await prepare("SELECT id FROM customers WHERE id = ?1", [customerId]).first()) {
      throw new AnalyticsInputError("Unknown customerId.");
    }
  }

  async function summary(input: PeriodInput) {
    const period = resolve(input);
    const result = report({ period }, operatingSources, operatingFormulas);
    return covered(period) ? result.available((await loadPnl(period)).totals) : result.unavailable();
  }

  async function revenueTrend(input: PeriodInput, serviceLineId?: string) {
    validateId(serviceLineId, "serviceLineId");
    const period = resolve(input);
    const result = report({ period, serviceLineId }, revenueSources, [operatingMetrics.revenuePence.formula]);
    if (!covered(period)) return result.unavailable();
    const data = await rows<FlowRow>(revenueLinesSql, [period.start, period.endExclusive, 1, serviceLineId ?? null]);
    if (serviceLineId && !data.length) throw new AnalyticsInputError("Unknown serviceLineId.");
    return result.available(monthlyRevenue(period, data));
  }

  async function expenseBreakdown(input: PeriodInput, categoryId?: string) {
    validateId(categoryId, "categoryId");
    const period = resolve(input);
    const result = report({ period, categoryId }, expenseSources, [
      operatingMetrics.expensesPence.formula, "Category share divides by all company operating expenses for the period.",
    ]);
    if (!covered(period)) return result.unavailable();
    const data = expensesWithShares(await rows<FlowRow>(expenseLinesSql, [period.start, period.endExclusive, 0]));
    if (!categoryId) return result.available(data);
    const filtered = data.filter((line) => line.id === categoryId);
    if (!filtered.length) throw new AnalyticsInputError("Unknown categoryId.");
    return result.available(filtered);
  }

  const comparisonReport = (scope: ReturnType<typeof resolveComparison>) => report(scope, operatingSources, [
    ...operatingFormulas, "Change is target minus baseline. Relative change uses a positive baseline. Margin change is in basis points.",
  ]);

  async function compare(input: PeriodInput, comparison: ComparisonInput = "previous") {
    const scope = resolveComparison(resolve(input), comparison, dataset.reportingDate);
    const result = comparisonReport(scope);
    if (!covered(scope.period)) return result.unavailable();
    const [target, baseline] = await Promise.all([
      loadPnl(scope.period), covered(scope.baseline) ? loadPnl(scope.baseline) : null,
    ]);
    return result.available(financialComparison(target.totals, baseline?.totals ?? null, scope.period.days !== scope.baseline.days));
  }

  async function profitDrivers(input: PeriodInput, comparison: ComparisonInput = "previous") {
    const scope = resolveComparison(resolve(input), comparison, dataset.reportingDate);
    const result = report(scope, operatingSources, [
      "Revenue contributions are target less baseline. Expense contributions are baseline less target.",
      "Ledger movement quantifies financial contributions. Business causation requires separate evidence.",
    ]);
    if (!covered(scope.period) || !covered(scope.baseline)) return result.unavailable();
    const [target, baseline] = await Promise.all([loadPnl(scope.period), loadPnl(scope.baseline)]);
    const lines = [
      ...contributions("revenue", target.revenueLines, baseline.revenueLines),
      ...contributions("expense", target.expenseLines, baseline.expenseLines),
    ].sort((a, b) => Math.abs(b.contributionPence) - Math.abs(a.contributionPence) || (a.kind === b.kind ? byId(a, b) : a.kind === "revenue" ? -1 : 1));
    return result.available(reconcileBridge({
      targetProfitPence: target.totals.profitPence,
      baselineProfitPence: baseline.totals.profitPence,
      profitChangePence: safeInteger(target.totals.profitPence - baseline.totals.profitPence),
      contributions: lines,
      warning: scope.period.days !== scope.baseline.days ? "unequal_period_lengths" : null,
    }));
  }

  async function customerRevenue(input: PeriodInput, { limit = 10, customerId, serviceLineId }: RankingOptions = {}) {
    validateLimit(limit, 20);
    validateId(customerId, "customerId");
    validateId(serviceLineId, "serviceLineId");
    const period = resolve(input);
    const result = report({ period, limit, customerId, serviceLineId }, [...revenueSources, "customers"], [
      operatingMetrics.revenuePence.formula, "Customer share divides by all company invoiced revenue in the selected period.",
    ]);
    if (!covered(period)) return result.unavailable();
    const ranking = await rows<{ id: string | null; label: string | null; reference: string | null; revenuePence: number | null;
      companyRevenuePence: number; validService: number }>(rankingSql, [
      period.start, period.endExclusive, serviceLineId ?? null, customerId ?? null, limit,
    ]);
    if (!ranking[0].validService) throw new AnalyticsInputError("Unknown serviceLineId.");
    if (customerId && ranking[0].id === null) throw new AnalyticsInputError("Unknown customerId.");
    const companyRevenuePence = safeInteger(ranking[0].companyRevenuePence);
    const data: RevenueRanking = {
      companyRevenuePence,
      customers: ranking.flatMap(({ id, label, reference, revenuePence }, index) =>
        id !== null && label !== null && reference !== null && revenuePence !== null
          ? [{ id, label, reference, revenuePence, rank: customerId ? null : index + 1, companyShare: ratio(revenuePence, companyRevenuePence) }]
          : []),
    };
    return result.available(data);
  }

  async function concentration(input: PeriodInput, topN = 5) {
    const ranked = await customerRevenue(input, { limit: topN });
    const result = report({ period: ranked.scope.period, topN }, ranked.provenance.sources, [
      "Top N customers' invoiced revenue divided by all company invoiced revenue in the selected period.",
    ]);
    if (ranked.status === "unavailable") return result.unavailable();
    const { customers, companyRevenuePence } = ranked.data;
    const topRevenuePence = sum(customers.map((customer) => customer.revenuePence));
    const data: Concentration = {
      companyRevenuePence, topRevenuePence, topCustomer: customers[0] ?? null,
      topShare: ratio(topRevenuePence, companyRevenuePence), customerCount: customers.length,
    };
    return result.available(data);
  }

  async function receivables(options: ReceivableOptions = {}) {
    const { customerId, list, limit = 10 } = options;
    const asOf = scopeDate(options.asOf);
    validateId(customerId, "customerId");
    validateLimit(limit, 50);
    if (list !== undefined && list !== "open" && list !== "overdue") throw new AnalyticsInputError("Unsupported invoice list.");
    const result = report({ asOf, customerId, list, limit: list ? limit : undefined }, receivableSources, receivableFormula);
    if (!withinCoverage(asOf, asOf, dataset)) return result.unavailable();
    await assertCustomer(customerId);
    const params = [asOf, customerId ?? null];
    const [aging, invoices] = await Promise.all([
      rows<AgingRow>(agingSql, params),
      list ? rows<OpenInvoice>(openInvoicesSql, [...params, list, limit]) : null,
    ]);
    const buckets = agingBuckets.map((bucket, index) => {
      const row = aging.find((entry) => entry.bucket === index);
      return { ...bucket, balancePence: safeInteger(row?.balancePence ?? 0), count: safeInteger(row?.count ?? 0) };
    });
    const data: Receivables = {
      buckets, invoices,
      outstandingPence: sum(buckets.map((bucket) => bucket.balancePence)),
      outstandingCount: sum(buckets.map((bucket) => bucket.count)),
      overduePence: sum(buckets.slice(1).map((bucket) => bucket.balancePence)),
      overdueCount: sum(buckets.slice(1).map((bucket) => bucket.count)),
    };
    for (const invoice of invoices ?? []) {
      safeInteger(invoice.facePence);
      safeInteger(invoice.allocatedPence);
      safeInteger(invoice.balancePence);
    }
    return result.available(data);
  }

  async function receipts(input: PeriodInput, customerId?: string) {
    validateId(customerId, "customerId");
    const period = resolve(input);
    const result = report({ period, customerId }, ["payments"], ["Sum of receipts by receipt date, separately from accrued revenue."]);
    if (!covered(period)) return result.unavailable();
    await assertCustomer(customerId);
    const [{ receivedPence, receiptCount }] = await rows<{ receivedPence: number; receiptCount: number }>(
      receiptsSql, [period.start, period.endExclusive, customerId ?? null],
    );
    return result.available({ receivedPence: safeInteger(receivedPence), receiptCount: safeInteger(receiptCount) });
  }

  function loadBudgetRows(period: Period, months: ReturnType<typeof monthBuckets>) {
    return months.some((month) => month.partial) ? [] : rows<BudgetRow>(budgetsSql, [period.start, period.endExclusive]);
  }

  async function budgetVariance(input: PeriodInput) {
    const period = resolve(input);
    const result = report({ period }, budgetSources, budgetFormula);
    if (!covered(period)) return result.unavailable();
    const months = monthBuckets(period);
    const [actual, budgets] = await Promise.all([loadPnl(period), loadBudgetRows(period, months)]);
    return result.available(budgetPerformance(actual, budgets, months));
  }

  async function marginTrend(input: PeriodInput) {
    const period = resolve(input);
    const result = report({ period }, operatingSources, operatingFormulas);
    return covered(period) ? result.available(monthlyPerformance(await loadPnl(period, true))) : result.unavailable();
  }

  async function pnl(input: PeriodInput, groupBy?: "month") {
    if (groupBy !== undefined && groupBy !== "month") throw new AnalyticsInputError("Unsupported profit and loss grouping.");
    const period = resolve(input);
    const result = report({ period, groupBy }, operatingSources, operatingFormulas);
    return covered(period) ? result.available(await loadPnl(period, groupBy === "month")) : result.unavailable();
  }

  async function overview(input: OverviewInput): Promise<OverviewReport> {
    const period = resolve(input.period);
    const asOf = scopeDate(input.asOf ?? period.end);
    const customerLimit = validateLimit(input.customerLimit ?? 10, 20);
    const scope = resolveComparison(period, input.comparison ?? "previous", dataset.reportingDate);
    const result = report({ period, asOf, customerLimit }, [...new Set([...budgetSources, ...receivableSources])], [
      ...operatingFormulas, ...budgetFormula, ...receivableFormula,
    ]);
    if (!covered(period)) return result.unavailable();
    const months = monthBuckets(period);
    const [current, baseline, ranking, balances, budgets] = await Promise.all([
      loadPnl(period, true),
      covered(scope.baseline) ? loadPnl(scope.baseline) : null,
      customerRevenue(input.period, { limit: customerLimit }),
      receivables({ asOf }),
      loadBudgetRows(period, months),
    ]);
    if (ranking.status !== "available") throw new Error("Overview and ranking coverage disagree.");
    const data: OverviewData = {
      kpis: current.totals,
      metricDefinitions: operatingMetrics,
      comparison: comparisonReport(scope).available(financialComparison(current.totals, baseline?.totals ?? null, period.days !== scope.baseline.days)),
      monthlyPerformance: monthlyPerformance(current),
      expenseBreakdown: expensesWithShares(current.expenseLines),
      customerRanking: ranking.data,
      budget: budgetPerformance(current, budgets, months),
      receivables: balances,
    };
    return result.available(data);
  }

  async function dimensions() {
    const [customers, serviceLines, expenseCategories] = await db.batch<{ id: string; label: string }>([
      db.prepare("SELECT id, name AS label FROM customers ORDER BY id LIMIT 50"),
      db.prepare("SELECT id, label FROM service_lines ORDER BY id LIMIT 30"),
      db.prepare("SELECT id, label FROM expense_categories ORDER BY id LIMIT 30"),
    ]);
    return { customers: customers.results, serviceLines: serviceLines.results, expenseCategories: expenseCategories.results };
  }

  return {
    dataset, summary, revenueTrend, expenseBreakdown, compare, profitDrivers, customerRevenue, concentration, receivables,
    receipts, budgetVariance, marginTrend, pnl, overview, dimensions,
  };
}
