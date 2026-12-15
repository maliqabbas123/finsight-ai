import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadLedger } from "../scripts/import-ledger.ts";
import type { PeriodInput } from "../src/shared/analytics.ts";
import worker from "../src/worker/index.ts";
import { DatasetUnavailableError, openAnalytics } from "../src/worker/analytics/index.ts";
import { agingSql, budgetsSql, expenseLinesSql, revenueLinesSql } from "../src/worker/analytics/queries.ts";
import { parseOverviewRequest } from "../src/worker/overview-request.ts";
import { createLocalD1 } from "./d1/runtime.ts";

const month = (year: number, month: number) => ({ kind: "month", year, month } as const);
const year = (year: number) => ({ kind: "year", year } as const);
const jan = month(2025, 1);
const feb = month(2025, 2);
const bothYears: PeriodInput = { kind: "range", start: "2025-01-01", end: "2026-12-31" };

function data<T>(result: { status: "available"; data: T } | { status: "unavailable" }) {
  if (result.status !== "available") throw new Error("Expected covered analytics.");
  return result.data;
}

type LocalD1 = Awaited<ReturnType<typeof createLocalD1>>;
type Analytics = Awaited<ReturnType<typeof openAnalytics>>;

// Amounts below were chosen to work through each calculation independently of the
// generated export. All reports run through the real migration and D1 binding.
async function seedHandLedger(db: LocalD1) {
  const dueDates = ["2026-04-01", "2026-03-31", "2026-03-02", "2026-03-01", "2026-01-31", "2026-01-30", "2026-01-01", "2025-12-31"];
  await db.execute([
    "INSERT INTO demo_dataset VALUES (1, 'hand-v1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '2025-01-01', '2026-12-31', '2026-12-31', 'ready')",
    "INSERT INTO customers VALUES ('a', 'C-A', 'Alder'), ('b', 'C-B', 'Birch'), ('c', 'C-C', 'Cedar'), ('d', 'C-D', 'Dale')",
    "INSERT INTO service_lines VALUES ('consulting', 'consulting', 'Consulting'), ('support', 'support', 'Support')",
    "INSERT INTO expense_categories VALUES ('payroll', 'payroll', 'Payroll'), ('rent', 'rent', 'Rent')",
    `INSERT INTO sales_invoices VALUES
      ('jan-a', 'INV-01', 'a', '2025-01-15', '2025-02-01'), ('jan-b', 'INV-02', 'b', '2025-01-31', '2025-02-28'),
      ('feb-a', 'INV-03', 'a', '2025-02-01', '2025-02-15'), ('feb-b', 'INV-04', 'b', '2025-02-28', '2025-03-31'),
      ('mar-a', 'INV-05', 'a', '2025-03-01', '2025-03-31'), ('dec-a', 'INV-06', 'a', '2025-12-31', '2026-01-30'),
      ('next-jan-a', 'INV-07', 'a', '2026-01-01', '2026-01-31'),
      ('future-due', 'INV-DUE', 'c', '2026-04-01', '2026-04-02'), ('future-issued', 'INV-ISSUE', 'c', '2026-04-02', '2026-04-02')`,
    `INSERT INTO invoice_line_items VALUES
      ('jan-a', 1, 'consulting', NULL, 8000), ('jan-a', 2, 'support', NULL, 2000), ('jan-b', 1, 'consulting', NULL, 10000),
      ('feb-a', 1, 'support', NULL, 6000), ('feb-b', 1, 'consulting', NULL, 4000),
      ('mar-a', 1, 'consulting', NULL, 12000), ('dec-a', 1, 'support', NULL, 3000),
      ('next-jan-a', 1, 'consulting', NULL, 5000), ('future-due', 1, 'support', NULL, 200), ('future-issued', 1, 'support', NULL, 300)`,
    ...dueDates.flatMap((date, i) => [
      `INSERT INTO sales_invoices VALUES ('aging-${i}', 'AGE-${i}', 'c', '${date}', '${date}')`,
      `INSERT INTO invoice_line_items VALUES ('aging-${i}', 1, 'support', NULL, ${(i + 1) * 100})`,
    ]),
    `INSERT INTO payments VALUES ('multi', 'RC-01', 'a', '2025-02-15', 8000), ('complete-b', 'RC-02', 'b', '2025-02-28', 10000),
      ('complete-a', 'RC-03', 'a', '2025-03-01', 5000), ('complete-feb-a', 'RC-04', 'a', '2025-03-02', 3000)`,
    `INSERT INTO payment_allocations VALUES ('multi', 'jan-a', 5000), ('multi', 'feb-a', 3000), ('complete-b', 'jan-b', 10000),
      ('complete-a', 'jan-a', 5000), ('complete-feb-a', 'feb-a', 3000)`,
    `INSERT INTO expenses VALUES ('one', 'EX-01', 'payroll', '2025-01-15', 4000, NULL),
      ('two', 'EX-02', 'rent', '2025-01-31', 1000, NULL), ('three', 'EX-03', 'payroll', '2025-02-01', 4400, NULL),
      ('four', 'EX-04', 'rent', '2025-02-28', 1600, NULL), ('five', 'EX-05', 'payroll', '2025-03-01', 3000, NULL),
      ('six', 'EX-06', 'rent', '2025-03-01', 1000, NULL), ('seven', 'EX-07', 'rent', '2025-12-31', 1000, NULL),
      ('eight', 'EX-08', 'rent', '2026-01-01', 2000, NULL)`,
    `INSERT INTO monthly_revenue_budgets VALUES ('2025-01-01', 'consulting', 19000), ('2025-01-01', 'support', 0),
      ('2025-02-01', 'consulting', 5000)`,
    `INSERT INTO monthly_expense_budgets VALUES ('2025-01-01', 'payroll', 4500), ('2025-01-01', 'rent', 500),
      ('2025-02-01', 'payroll', 4000), ('2025-02-01', 'rent', 2000)`,
  ]);
}

async function request(db: LocalD1, query: string, method = "GET") {
  return worker.fetch(new Request(`http://finsight.test/api/overview${query}`, { method }), { DB: db.db });
}

describe("independently worked ledger on local D1", () => {
  let local: LocalD1;
  let analytics: Analytics;
  beforeAll(async () => {
    local = await createLocalD1();
    await local.migrate();
    await seedHandLedger(local);
    analytics = await openAnalytics(local.db);
  });
  afterAll(async () => { await local?.close(); });

  it("recognizes invoices independently of payments across months, quarters, years and inclusive ranges", async () => {
    expect(data(await analytics.summary(jan))).toMatchObject({ revenuePence: 20000, expensesPence: 5000, profitPence: 15000, margin: { valueBp: 7500 } });
    expect(data(await analytics.summary({ kind: "quarter", year: 2025, quarter: 1 }))).toMatchObject({
      revenuePence: 42000, expensesPence: 15000, profitPence: 27000, margin: { valueBp: 6429 },
    });
    expect(data(await analytics.summary(year(2025)))).toMatchObject({ revenuePence: 45800, expensesPence: 16000, profitPence: 29800 });
    expect(data(await analytics.summary({ kind: "range", start: "2025-01-31", end: "2025-02-01" }))).toMatchObject({
      revenuePence: 16000, expensesPence: 5400, profitPence: 10600, margin: { valueBp: 6625 },
    });
    expect(data(await analytics.receipts(jan))).toEqual({ receivedPence: 0, receiptCount: 0 });
    expect(data(await analytics.receipts(feb))).toEqual({ receivedPence: 18000, receiptCount: 2 });
  });

  it("reconciles P&L, expense shares and monthly trends with empty and partial buckets", async () => {
    const q1 = { kind: "quarter", year: 2025, quarter: 1 } as const;
    const report = data(await analytics.pnl(q1, "month"));
    expect(report.revenueLines.map((line) => [line.id, line.amountPence])).toEqual([["consulting", 34000], ["support", 8000]]);
    expect(report.expenseLines.map((line) => [line.id, line.amountPence])).toEqual([["payroll", 11400], ["rent", 3600]]);
    expect(report.months?.map((row) => row.margin.valueBp)).toEqual([7500, 4000, 6667]);
    expect(data(await analytics.marginTrend(q1)).map((row) => row.profitPence)).toEqual([15000, 4000, 8000]);
    expect(data(await analytics.expenseBreakdown(feb, "rent"))).toEqual([
      { id: "rent", label: "Rent", amountPence: 1600, share: { valueBp: 2667, reason: null } },
    ]);
    expect(data(await analytics.revenueTrend({ kind: "range", start: "2025-02-28", end: "2025-04-30" }, "consulting"))).toEqual([
      { month: "2025-02", start: "2025-02-28", end: "2025-02-28", partial: true, revenuePence: 4000 },
      { month: "2025-03", start: "2025-03-01", end: "2025-03-31", partial: false, revenuePence: 12000 },
      { month: "2025-04", start: "2025-04-01", end: "2025-04-30", partial: false, revenuePence: 0 },
    ]);
  });

  it("compares prior and year-over-year periods and reconciles the ledger driver bridge", async () => {
    const comparison = data(await analytics.compare(feb));
    expect(comparison.changes).toMatchObject({
      revenue: { deltaPence: -10000, relative: { valueBp: -5000 } },
      expenses: { deltaPence: 1000 }, profit: { deltaPence: -11000 }, marginChangeBp: { valueBp: -3500 },
    });
    expect(comparison.warning).toBe("unequal_period_lengths");
    const bridge = data(await analytics.profitDrivers(feb));
    expect(bridge.profitChangePence).toBe(-11000);
    expect(bridge.contributions.map((line) => [line.id, line.contributionPence])).toEqual([
      ["consulting", -14000], ["support", 4000], ["rent", -600], ["payroll", -400],
    ]);
    expect(data(await analytics.compare(month(2026, 1), "year-over-year")).changes?.profit.deltaPence).toBe(-10200);
    expect(data(await analytics.compare(jan))).toMatchObject({ baseline: null, changes: null, baselineUnavailable: "outside_coverage" });
    expect((await analytics.profitDrivers(jan)).status).toBe("unavailable");
  });

  it("ranks tied customers deterministically and applies the unfiltered denominator", async () => {
    const ranked = data(await analytics.customerRevenue(jan));
    expect(ranked.customers.map(({ id, rank, revenuePence, companyShare }) => [id, rank, revenuePence, companyShare.valueBp]))
      .toEqual([["a", 1, 10000, 5000], ["b", 2, 10000, 5000]]);
    expect(data(await analytics.customerRevenue(jan, { limit: 1, serviceLineId: "consulting" }))).toMatchObject({
      companyRevenuePence: 20000, customers: [{ id: "b", revenuePence: 10000, companyShare: { valueBp: 5000 } }],
    });
    expect(data(await analytics.customerRevenue(jan, { customerId: "d" })).customers[0]).toMatchObject({ revenuePence: 0, rank: null });
    expect(data(await analytics.concentration(jan, 2))).toMatchObject({
      topCustomer: { id: "a", revenuePence: 10000 }, customerCount: 2, topRevenuePence: 20000, topShare: { valueBp: 10000 },
    });
    expect(data(await analytics.concentration(jan, 1)).topShare.valueBp).toBe(5000);
  });

  it("accounts for consolidated and partial payments as of their dates, without truncating totals", async () => {
    expect(data(await analytics.receivables({ asOf: "2025-02-14" }))).toMatchObject({
      outstandingPence: 26000, outstandingCount: 3, overduePence: 10000, overdueCount: 1,
    });
    const partial = data(await analytics.receivables({ asOf: "2025-02-15", list: "overdue", limit: 1 }));
    expect(partial).toMatchObject({
      outstandingPence: 18000, outstandingCount: 3, overduePence: 5000, overdueCount: 1,
      invoices: [{ invoiceId: "jan-a", allocatedPence: 5000, facePence: 10000, balancePence: 5000 }],
    });
    expect(data(await analytics.receivables({ asOf: "2025-02-28", list: "open", limit: 1 }))).toMatchObject({
      outstandingPence: 12000, outstandingCount: 3, overduePence: 8000, overdueCount: 2, invoices: [{ invoiceId: "jan-a" }],
    });
    expect(data(await analytics.receivables({ asOf: "2025-03-01" })).outstandingPence).toBe(19000);
  });

  it("covers every aging boundary, due-today and future-issued invoices", async () => {
    const aging = data(await analytics.receivables({ asOf: "2026-04-01", customerId: "c" }));
    expect(aging.buckets.map((bucket) => [bucket.id, bucket.count, bucket.balancePence])).toEqual([
      ["current", 2, 300], ["1-30", 2, 500], ["31-60", 2, 900], ["61-90", 2, 1300], ["91+", 1, 800],
    ]);
    expect(aging).toMatchObject({ outstandingPence: 3800, outstandingCount: 9, overduePence: 3500, overdueCount: 7 });
  });

  it("reports actual-versus-budget signs, planned zero, missing rows and partial months", async () => {
    const budget = data(await analytics.budgetVariance(jan));
    expect(budget.revenue).toMatchObject({ actualPence: 20000, budgetPence: 19000, variance: { favorablePence: 1000, relative: { valueBp: 526 } } });
    expect(budget.revenueLines[0].variance).toMatchObject({ favorablePence: -1000, direction: "unfavorable" });
    expect(budget.revenueLines[1]).toMatchObject({ budgetPence: 0, variance: { favorablePence: 2000, relative: { valueBp: null } } });
    expect(budget.expenseLines.map((line) => line.variance?.favorablePence)).toEqual([500, -500]);
    expect(budget.operatingProfit).toMatchObject({ actualPence: 15000, budgetPence: 14000 });
    expect(data(await analytics.budgetVariance(feb)).revenue).toMatchObject({ actualPence: 10000, budgetPence: null, reason: "missing_budget_rows" });
    const partial = await analytics.budgetVariance({ kind: "range", start: "2025-01-15", end: "2025-01-31" });
    expect(data(partial).revenue).toMatchObject({ actualPence: 20000, budgetPence: null, reason: "partial_calendar_month" });
  });

  it("distinguishes empty covered periods, invalid values, and dates outside the snapshot", async () => {
    const zero = data(await analytics.summary(month(2025, 4)));
    expect(zero).toMatchObject({ profitPence: 0, revenuePence: 0, expensesPence: 0, margin: { valueBp: null } });
    expect(data(await analytics.concentration(month(2025, 4))).topShare.valueBp).toBeNull();
    expect(await analytics.summary(year(2024))).toMatchObject({ status: "unavailable", reason: "outside_coverage" });
    expect((await analytics.receivables({ asOf: "2027-01-01" })).status).toBe("unavailable");
    await expect(analytics.revenueTrend(jan, "unknown")).rejects.toThrow("Unknown serviceLineId");
    await expect(analytics.customerRevenue(jan, { customerId: "no-customer" })).rejects.toThrow("Unknown customerId");
    await expect(analytics.expenseBreakdown(jan, "'")).rejects.toThrow("ledger ID");
    await expect(analytics.receivables({ list: "open", limit: 51 })).rejects.toThrow("limit");
    await expect(analytics.summary(month(2025, 13))).rejects.toThrow("month");
  });
});

describe("M1 release on local D1", () => {
  let local: LocalD1;
  let analytics: Analytics;
  beforeAll(async () => {
    local = await createLocalD1();
    await local.migrate();
    const source = JSON.parse(readFileSync("data/demo/ledger.json", "utf8"));
    const manifest = JSON.parse(readFileSync("data/demo/manifest.json", "utf8"));
    await loadLedger(local.execute, source, manifest);
    analytics = await openAnalytics(local.db);
  });
  afterAll(async () => { await local?.close(); });

  it("cross-checks the independent M1 control figures against receipts, receivables, and operating profit", async () => {
    expect(data(await analytics.summary(bothYears))).toMatchObject({ revenuePence: 212487820, expensesPence: 116626600, profitPence: 95861220 });
    expect(data(await analytics.receipts(bothYears))).toEqual({ receivedPence: 201604559, receiptCount: 431 });
    expect(data(await analytics.receivables())).toMatchObject({
      outstandingPence: 10883261, overduePence: 4894934, outstandingCount: 21, overdueCount: 4,
    });
    expect(data(await analytics.summary(year(2025))).profitPence).toBe(57212500);
    expect(data(await analytics.summary(year(2026)))).toMatchObject({ profitPence: 38648720, margin: { valueBp: 3744 } });
    expect(data(await analytics.profitDrivers(year(2026))).profitChangePence).toBe(-18563780);
    expect(data(await analytics.concentration(bothYears, 1)).topShare.valueBp).toBe(3015);
    expect(data(await analytics.budgetVariance(year(2026))).expenses.variance?.favorablePence).toBe(-7745100);
    // October control totals are from the frozen M1 manifest.
    const october = month(2026, 10);
    expect(data(await analytics.revenueTrend(october))[0].revenuePence).toBe(9144720);
    expect(data(await analytics.pnl(october)).totals).toMatchObject({ expensesPence: 6916400, profitPence: 2228320, margin: { valueBp: 2437 } });
  });

  it("uses the same metrics, trends, breakdowns, ranking, budgets and receivables in the API", async () => {
    const query = "?period=2026&comparison=year-over-year&asOf=2026-10-31&customerLimit=3";
    const response = await request(local, query);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const expected = await analytics.overview(parseOverviewRequest(new URLSearchParams(query)));
    expect(await response.json()).toEqual(JSON.parse(JSON.stringify(expected)));
    const overview = data(expected);
    expect(overview.kpis).toEqual(data(await analytics.summary(year(2026))));
    expect(overview.monthlyPerformance).toEqual(data(await analytics.marginTrend(year(2026))));
    expect(overview.comparison).toEqual(await analytics.compare(year(2026), "year-over-year"));
    expect(overview.expenseBreakdown).toEqual(data(await analytics.expenseBreakdown(year(2026))));
    expect(overview.customerRanking).toEqual(data(await analytics.customerRevenue(year(2026), { limit: 3 })));
    expect(overview.budget).toEqual(data(await analytics.budgetVariance(year(2026))));
    expect(data(overview.receivables)).toEqual(data(await analytics.receivables({ asOf: "2026-10-31" })));
    expect(expected.provenance.dataset.synthetic).toBe(true);
    expect((await request(local, "?period=2026", "POST")).status).toBe(405);
    expect((await request(local, "?period=2026&start=2026-01-01")).status).toBe(400);
  });

  it("uses bounded SQL and the existing date and invoice-allocation indexes", async () => {
    // Fixed literals here are solely for the plan, while service calls above use binding.
    const plans = await local.execute([
      `EXPLAIN QUERY PLAN ${revenueLinesSql.replaceAll("?1", "'2026-10-01'").replaceAll("?2", "'2026-11-01'").replaceAll("?3", "1").replaceAll("?4", "NULL")}`,
      `EXPLAIN QUERY PLAN ${expenseLinesSql.replaceAll("?1", "'2026-10-01'").replaceAll("?2", "'2026-11-01'").replaceAll("?3", "1")}`,
      `EXPLAIN QUERY PLAN ${agingSql.replaceAll("?1", "'2026-10-31'").replaceAll("?2", "NULL")}`,
      `EXPLAIN QUERY PLAN ${budgetsSql.replaceAll("?1", "'2026-10-01'").replaceAll("?2", "'2026-11-01'")}`,
    ]);
    expect(JSON.stringify(plans[0])).toMatch(/invoices_issued/);
    expect(JSON.stringify(plans[1])).toMatch(/expenses_recognized/);
    expect(JSON.stringify(plans[2])).toMatch(/allocations_invoice/);
    expect(JSON.stringify(plans[3])).toMatch(/month_start[<>?=]/);
  });
});

it("requires a published dataset and distinguishes it from invalid HTTP input", async () => {
  const local = await createLocalD1();
  try {
    expect((await request(local, "")).status).toBe(503);
    await local.migrate();
    expect((await request(local, "?period=bad")).status).toBe(400);
    expect((await request(local, "")).status).toBe(503);
    await local.execute(["INSERT INTO demo_dataset VALUES (1, 'pending', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '2025-01-01', '2026-12-31', '2026-12-31', 'loading')"]);
    await expect(openAnalytics(local.db)).rejects.toBeInstanceOf(DatasetUnavailableError);
    expect((await request(local, "")).status).toBe(503);
  } finally {
    await local.close();
  }
});
