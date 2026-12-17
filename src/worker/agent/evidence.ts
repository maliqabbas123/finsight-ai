import { operatingMetrics } from "../../shared/analytics";
import type { AssistantChart, AssistantMetric, AssistantTable, MetricUnit } from "../../shared/assistant";
import type {
  BreakdownLine, BudgetMeasure, BudgetPerformance, Concentration, FinancialComparison, Financials, MonthBucket,
  MonthlyFinancials, ProfitAndLoss, ProfitBridge, Ratio, Receivables, RevenueRanking,
} from "../../shared/analytics";

export function evidence(toolRunId: string) {
  const facts: AssistantMetric[] = [];
  const tables: AssistantTable[] = [];
  const charts: AssistantChart[] = [];
  const fact = (key: string, label: string, unit: MetricUnit, value: number | null, reason: string | null = null) => {
    if (value !== null && !Number.isSafeInteger(value)) throw new Error("Expected a verified integer metric.");
    facts.push({ id: `${toolRunId}.${key}`, toolRunId, label, unit, value, reason });
  };
  return {
    facts, tables, charts, fact,
    ratio(key: string, label: string, ratio: Ratio, unit: MetricUnit = "basis_points") {
      fact(key, label, unit, ratio.valueBp, ratio.reason);
    },
    table(key: string, title: string, columns: AssistantTable["columns"], rows: AssistantTable["rows"]) {
      if (rows.length) tables.push({ id: `${toolRunId}.${key}`, toolRunId, title, columns, rows });
    },
    chart(key: string, title: string, kind: AssistantChart["kind"], unit: MetricUnit, categories: string[], series: AssistantChart["series"]) {
      if (categories.length) charts.push({ id: `${toolRunId}.${key}`, toolRunId, title, kind, unit, categories, series });
    },
  };
}

export type Evidence = ReturnType<typeof evidence>;
const text = (label: string) => ({ label, unit: "text" as const });
const money = (label: string) => ({ label, unit: "pence" as const });
const percent = (label: string) => ({ label, unit: "basis_points" as const });
const count = (label: string) => ({ label, unit: "count" as const });
const monthlyKeys = (rows: MonthBucket[]) => rows.map(({ month, partial, start, end }) => partial ? `${start} to ${end}` : month);

export function operating(out: Evidence, f: Financials, prefix = "", label = "") {
  out.fact(`${prefix}revenue`, label + operatingMetrics.revenuePence.label, "pence", f.revenuePence);
  out.fact(`${prefix}expenses`, label + operatingMetrics.expensesPence.label, "pence", f.expensesPence);
  out.fact(`${prefix}profit`, label + "Company operating profit", "pence", f.profitPence);
  out.ratio(`${prefix}margin`, label + "Company operating margin", f.margin);
}

export function financialSummary(out: Evidence, data: Financials) {
  operating(out, data);
  out.table("summary", "Financial summary", [text("Metric"), money("Amount"), percent("Rate")], [
    ["Invoiced revenue", data.revenuePence, null], ["Operating expenses", data.expensesPence, null],
    ["Operating profit", data.profitPence, null], ["Operating margin", null, data.margin.valueBp],
  ]);
  operatingChart(out, data);
}

function operatingChart(out: Evidence, data: Financials) {
  out.chart("operating-totals", "Operating totals", "bar", "pence", ["Revenue", "Expenses", "Operating profit"], [
    { label: "Amount", values: [data.revenuePence, data.expensesPence, data.profitPence] },
  ]);
  out.chart("operating-margin", "Operating margin", "bar", "basis_points", ["Operating margin"],
    [{ label: "Operating margin", values: [data.margin.valueBp] }]);
}

function rankedLines(out: Evidence, key: string, rows: BreakdownLine[]) {
  rows.forEach((row, i) => out.fact(`${key}-${i + 1}`, row.label, "pence", row.amountPence));
}

export function pnl(out: Evidence, data: ProfitAndLoss) {
  operating(out, data.totals);
  operatingChart(out, data.totals);
  rankedLines(out, "service", data.revenueLines);
  rankedLines(out, "category", data.expenseLines);
  out.table("service-revenue", "Revenue by service line", [text("Service line"), money("Invoiced revenue")],
    data.revenueLines.map(({ label, amountPence }) => [label, amountPence]));
  out.chart("service-revenue", "Invoiced revenue by service line", "bar", "pence", data.revenueLines.map(({ label }) => label),
    [{ label: "Invoiced revenue", values: data.revenueLines.map(({ amountPence }) => amountPence) }]);
  out.table("pnl", "Profit and loss", [text("Group"), text("Line"), money("Amount")], [
    ...data.revenueLines.map((row) => ["Revenue", row.label, row.amountPence]),
    ...data.expenseLines.map((row) => ["Operating expenses", row.label, row.amountPence]),
    ["Total", "Operating profit", data.totals.profitPence],
  ]);
  if (data.months) monthly(out, data.months);
}

export function revenueTrend(out: Evidence, data: Array<MonthBucket & { revenuePence: number }>) {
  const dates = monthlyKeys(data);
  out.fact("period-revenue", "Invoiced revenue for the reporting period", "pence", data.reduce((sum, row) => sum + row.revenuePence, 0));
  data.forEach((row, i) => out.fact(`month-${i + 1}`, `Invoiced revenue for ${dates[i]}`, "pence", row.revenuePence));
  out.table("monthly", "Monthly revenue", [text("Period"), money("Invoiced revenue")],
    data.map((row, i) => [dates[i], row.revenuePence]));
  out.chart("trend", "Monthly revenue", "line", "pence", dates, [
    { label: "Invoiced revenue", values: data.map((row) => row.revenuePence) },
  ]);
}

export function monthly(out: Evidence, data: MonthlyFinancials[]) {
  const dates = monthlyKeys(data);
  data.forEach((row, i) => out.ratio(`margin-${i + 1}`, `Operating margin for ${dates[i]}`, row.margin));
  out.table("performance", "Monthly operating performance",
    [text("Period"), money("Revenue"), money("Expenses"), money("Operating profit"), percent("Operating margin")],
    data.map((row, i) => [dates[i], row.revenuePence, row.expensesPence, row.profitPence, row.margin.valueBp]));
  out.chart("margin-trend", "Operating margin trend", "line", "basis_points", dates, [
    { label: "Operating margin", values: data.map((row) => row.margin.valueBp) },
  ]);
  out.chart("profit-trend", "Operating profit trend", "line", "pence", dates, [
    { label: "Operating profit", values: data.map((row) => row.profitPence) },
  ]);
}

export function expenses(out: Evidence, data: Array<BreakdownLine & { share: Ratio }>) {
  rankedLines(out, "expense", data);
  data.forEach((row, i) => out.ratio(`expense-share-${i + 1}`, `${row.label} share of company expenses`, row.share));
  out.table("expenses", "Expense breakdown", [text("Category"), money("Expense"), percent("Share of company expenses")],
    data.map((row) => [row.label, row.amountPence, row.share.valueBp]));
  out.chart("expense-mix", "Expenses by category", "bar", "pence", data.map((row) => row.label),
    [{ label: "Expense", values: data.map((row) => row.amountPence) }]);
}

export function comparison(out: Evidence, data: FinancialComparison) {
  operating(out, data.target, "target-", "Target · ");
  if (data.baseline) operating(out, data.baseline, "baseline-", "Baseline · ");
  if (!data.changes) out.fact("profit-change", "Operating profit change", "pence", null, data.baselineUnavailable);
  if (data.changes) {
    const { revenue, expenses, profit, marginChangeBp } = data.changes;
    for (const [key, label, change] of [["revenue", "Invoiced revenue", revenue],
      ["expenses", "Operating expense", expenses], ["profit", "Operating profit", profit]] as const) {
      out.fact(`${key}-change`, `${label} change`, "pence", change.deltaPence);
      out.ratio(`${key}-change-relative`, `${label} relative change`, change.relative);
    }
    out.ratio("margin-change", "Operating margin change", marginChangeBp, "percentage_point_basis_points");
  }
  out.table("comparison", "Financial period comparison", [text("Metric"), money("Target"), money("Baseline"), money("Change")], [
    ["Invoiced revenue", data.target.revenuePence, data.baseline?.revenuePence ?? null, data.changes?.revenue.deltaPence ?? null],
    ["Operating expenses", data.target.expensesPence, data.baseline?.expensesPence ?? null, data.changes?.expenses.deltaPence ?? null],
    ["Operating profit", data.target.profitPence, data.baseline?.profitPence ?? null, data.changes?.profit.deltaPence ?? null],
  ]);
  out.chart("period-comparison", "Financial period comparison", "bar", "pence", ["Revenue", "Expenses", "Operating profit"], [
    { label: "Target", values: [data.target.revenuePence, data.target.expensesPence, data.target.profitPence] },
    { label: "Baseline", values: [data.baseline?.revenuePence ?? null, data.baseline?.expensesPence ?? null, data.baseline?.profitPence ?? null] },
  ]);
}

export function drivers(out: Evidence, data: ProfitBridge) {
  out.fact("profit-change", "Operating profit change", "pence", data.profitChangePence);
  data.contributions.forEach((row, i) =>
    out.fact(`driver-${i + 1}`, `${row.label} ${row.kind} contribution to profit change`, "pence", row.contributionPence));
  out.table("bridge", "Reconciled operating profit drivers",
    [text("Line"), text("Type"), money("Baseline"), money("Target"), money("Contribution to profit change")],
    data.contributions.map((row) => [row.label, row.kind, row.baselinePence, row.targetPence, row.contributionPence]));
  out.chart("drivers", "Contribution to operating profit change", "bar", "pence",
    data.contributions.map((row) => row.label), [{ label: "Contribution", values: data.contributions.map((row) => row.contributionPence) }]);
}

export function customerRanking(out: Evidence, data: RevenueRanking) {
  data.customers.forEach((row, i) => {
    out.fact(`customer-${i + 1}`, `${row.label} invoiced revenue`, "pence", row.revenuePence);
    out.ratio(`share-${i + 1}`, `${row.label} share of company revenue`, row.companyShare);
  });
  if (!data.customers.length) out.fact("company-revenue", "Company invoiced revenue", "pence", data.companyRevenuePence);
  out.table("ranking", "Customer revenue", [count("Rank"), text("Customer"), money("Invoiced revenue"), percent("Company share")],
    data.customers.map((row) => [row.rank, row.label, row.revenuePence, row.companyShare.valueBp]));
  out.chart("customer-revenue", "Ranked customer revenue", "bar", "pence", data.customers.map(({ label }) => label),
    [{ label: "Invoiced revenue", values: data.customers.map(({ revenuePence }) => revenuePence) }]);
}

export function concentration(out: Evidence, data: Concentration) {
  out.ratio("top-share", `Combined company revenue share of the top ${data.customerCount} ranked customers`, data.topShare);
  out.fact("top-revenue", "Combined invoiced revenue of ranked customers", "pence", data.topRevenuePence);
  out.fact("company-revenue", "Company invoiced revenue", "pence", data.companyRevenuePence);
  out.table("concentration", "Customer revenue concentration", [text("Group"), money("Revenue"), percent("Company share")], [
    ["Ranked customers", data.topRevenuePence, data.topShare.valueBp], ["Company total", data.companyRevenuePence, null],
  ]);
  out.chart("concentration-share", "Ranked customers’ share of company revenue", "bar", "basis_points", ["Ranked customers"], [
    { label: "Company share", values: [data.topShare.valueBp] },
  ]);
  if (data.topCustomer) out.ratio("largest-share", `${data.topCustomer.label} share of company revenue`, data.topCustomer.companyShare);
}

export function receivables(out: Evidence, data: Receivables) {
  out.fact("outstanding", "Outstanding invoice balance", "pence", data.outstandingPence);
  out.fact("overdue", "Overdue invoice balance", "pence", data.overduePence);
  out.fact("outstanding-count", "Open invoice count", "count", data.outstandingCount);
  out.fact("overdue-count", "Overdue invoice count", "count", data.overdueCount);
  data.buckets.forEach((row, i) => out.fact(`aging-${i + 1}`, `${row.label} open balance`, "pence", row.balancePence));
  out.table("aging", "Receivables aging", [text("Aging bucket"), count("Invoices"), money("Balance")],
    data.buckets.map((row) => [row.label, row.count, row.balancePence]));
  out.chart("aging-bars", "Open balance by aging bucket", "bar", "pence", data.buckets.map((row) => row.label),
    [{ label: "Open balance", values: data.buckets.map((row) => row.balancePence) }]);
  const overdue = data.buckets.slice(1);
  out.chart("overdue-bars", "Overdue balance by aging bucket", "bar", "pence", overdue.map(({ label }) => label),
    [{ label: "Overdue balance", values: overdue.map(({ balancePence }) => balancePence) }]);
  if (data.invoices) out.table("invoices", "Invoice balances",
    [text("Invoice"), text("Customer"), text("Due date"), money("Face value"), money("Allocated"), money("Open balance")],
    data.invoices.map((row) => [row.invoiceNumber, row.customerName, row.dueOn, row.facePence, row.allocatedPence, row.balancePence]));
}

export function budgets(out: Evidence, data: BudgetPerformance) {
  const totals = [["revenue", "Invoiced revenue", data.revenue], ["expenses", "Operating expenses", data.expenses],
    ["profit", "Operating profit", data.operatingProfit]] as const;
  for (const [key, label, measure] of totals) {
    out.fact(`${key}-variance`, `${label} variance (favorable-signed)`, "pence", measure.variance?.favorablePence ?? null, measure.reason);
    out.fact(`${key}-actual`, `${label} actual`, "pence", measure.actualPence);
    out.fact(`${key}-budget`, `${label} budget`, "pence", measure.budgetPence, measure.reason);
    if (measure.variance) out.ratio(`${key}-variance-relative`, `${label} relative variance (favorable-signed)`, measure.variance.relative);
  }
  const row = (label: string, item: BudgetMeasure) =>
    [label, item.actualPence, item.budgetPence, item.variance?.favorablePence ?? null, item.variance?.direction ?? null];
  const columns = [text("Line"), money("Actual"), money("Budget"), money("Favorable-signed variance"), text("Direction")];
  out.table("budget", "Actual versus budget", columns, totals.map(([, label, measure]) => row(label, measure)));
  out.chart("budget-comparison", "Actual versus budget", "bar", "pence", totals.map(([, label]) => label), [
    { label: "Actual", values: totals.map(([, , item]) => item.actualPence) },
    { label: "Budget", values: totals.map(([, , item]) => item.budgetPence) },
  ]);
  for (const [kind, lines] of [["service", data.revenueLines], ["category", data.expenseLines]] as const) {
    lines.forEach((line, i) =>
      out.fact(`${kind}-variance-${i + 1}`, `${line.label} variance (favorable-signed)`, "pence", line.variance?.favorablePence ?? null, line.reason));
  }
  out.table("budget-lines", "Budget details", columns,
    [...data.revenueLines, ...data.expenseLines].map((line) => row(line.label, line)));
}
