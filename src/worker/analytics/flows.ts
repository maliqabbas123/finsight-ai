import type { BreakdownLine, BudgetPerformance, BudgetReason, MonthBucket, Period, ProfitAndLoss } from "../../shared/analytics";
import { budgetMeasure, financials, safeInteger, sum } from "./calculations";
import { monthBuckets } from "./periods";

export type FlowRow = BreakdownLine & { month: string | null };
export type BudgetRow = { kind: "revenue" | "expense"; id: string; months: number; amountPence: number };

function groupLines(rows: FlowRow[]) {
  const totals = new Map<string, BreakdownLine>();
  const months = new Map<string, Map<string, number>>();
  for (const { id, label, amountPence, month } of rows) {
    totals.set(id, { id, label, amountPence: safeInteger((totals.get(id)?.amountPence ?? 0) + safeInteger(amountPence)) });
    if (month) {
      const bucket = months.get(month) ?? new Map<string, number>();
      bucket.set(id, amountPence);
      months.set(month, bucket);
    }
  }
  const lines = [...totals.values()];
  return { lines, forMonth: (month: string) => lines.map(({ id, label }) => ({
    id, label, amountPence: months.get(month)?.get(id) ?? 0,
  })) };
}

function totalLines(lines: BreakdownLine[]) {
  return sum(lines.map((line) => line.amountPence));
}

export function profitAndLoss(period: Period, revenueRows: FlowRow[], expenseRows: FlowRow[], monthly: boolean): ProfitAndLoss {
  const revenue = groupLines(revenueRows);
  const expenses = groupLines(expenseRows);
  return {
    totals: financials(totalLines(revenue.lines), totalLines(expenses.lines)),
    revenueLines: revenue.lines,
    expenseLines: expenses.lines,
    months: monthly ? monthBuckets(period).map((bucket) => {
      const revenueLines = revenue.forMonth(bucket.month);
      const expenseLines = expenses.forMonth(bucket.month);
      return { ...bucket, ...financials(totalLines(revenueLines), totalLines(expenseLines)), revenueLines, expenseLines };
    }) : null,
  };
}

export function monthlyRevenue(period: Period, rows: FlowRow[]): Array<MonthBucket & { revenuePence: number }> {
  const revenue = groupLines(rows);
  return monthBuckets(period).map((bucket) => ({ ...bucket, revenuePence: totalLines(revenue.forMonth(bucket.month)) }));
}

export function monthlyPerformance(report: ProfitAndLoss) {
  return (report.months ?? []).map(({ month, start, end, partial, revenuePence, expensesPence, profitPence, margin }) =>
    ({ month, start, end, partial, revenuePence, expensesPence, profitPence, margin }));
}

export function budgetPerformance(actual: ProfitAndLoss, rows: BudgetRow[], months: MonthBucket[]): BudgetPerformance {
  const partial = months.some((month) => month.partial);
  const lookup = new Map(rows.map((row) => [`${row.kind}:${row.id}`, row]));
  function lines(kind: "revenue" | "expense", measures: BreakdownLine[]) {
    return measures.map(({ id, label, amountPence }) => {
      const row = lookup.get(`${kind}:${id}`);
      const budget = partial ? "partial_calendar_month" : row?.months === months.length ? row.amountPence : "missing_budget_rows";
      return { id, label, ...budgetMeasure(amountPence, budget, kind) };
    });
  }
  function total(rows: BudgetPerformance["revenueLines"]): number | BudgetReason {
    if (partial) return "partial_calendar_month";
    const amounts = rows.flatMap((row) => row.budgetPence === null ? [] : [row.budgetPence]);
    return amounts.length === rows.length && rows.length > 0 ? sum(amounts) : "missing_budget_rows";
  }
  const revenueLines = lines("revenue", actual.revenueLines);
  const expenseLines = lines("expense", actual.expenseLines);
  const revenue = total(revenueLines);
  const expenses = total(expenseLines);
  const profit = typeof revenue === "number" && typeof expenses === "number"
    ? safeInteger(revenue - expenses)
    : partial ? "partial_calendar_month" : "missing_budget_rows";
  return {
    revenue: budgetMeasure(actual.totals.revenuePence, revenue, "revenue"),
    expenses: budgetMeasure(actual.totals.expensesPence, expenses, "expense"),
    operatingProfit: budgetMeasure(actual.totals.profitPence, profit, "profit"),
    revenueLines, expenseLines,
  };
}
