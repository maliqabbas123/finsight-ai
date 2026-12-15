import { describe, expect, it } from "vitest";
import { budgetMeasure, financialComparison, financials, ratio } from "../src/worker/analytics/calculations.ts";
import { monthBuckets, resolveComparison, resolvePeriod, validateDate } from "../src/worker/analytics/periods.ts";
import { parseOverviewRequest } from "../src/worker/overview-request.ts";

const reportingDate = "2026-12-31";
const resolve = (input: Parameters<typeof resolvePeriod>[0]) => resolvePeriod(input, reportingDate);

describe("reporting periods", () => {
  it("uses inclusive calendar dates and exclusive query bounds", () => {
    expect(resolve({ kind: "month", year: 2024, month: 2 })).toEqual({
      kind: "month", start: "2024-02-01", end: "2024-02-29", endExclusive: "2024-03-01", days: 29,
    });
    expect(resolve({ kind: "quarter", year: 2026, quarter: 4 })).toMatchObject({
      start: "2026-10-01", end: "2026-12-31", endExclusive: "2027-01-01", days: 92,
    });
    expect(resolve({ kind: "year", year: 2025 })).toMatchObject({ start: "2025-01-01", days: 365 });
    expect(monthBuckets(resolve({ kind: "range", start: "2026-01-30", end: "2026-03-02" }))).toEqual([
      { month: "2026-01", start: "2026-01-30", end: "2026-01-31", partial: true },
      { month: "2026-02", start: "2026-02-01", end: "2026-02-28", partial: false },
      { month: "2026-03", start: "2026-03-01", end: "2026-03-02", partial: true },
    ]);
  });

  it("anchors relative periods to the reporting date, including completed months", () => {
    expect(resolve({ kind: "relative", preset: "today" }).start).toBe(reportingDate);
    expect(resolve({ kind: "relative", preset: "last-quarter" }).start).toBe("2026-07-01");
    expect(resolve({ kind: "relative", preset: "last-year" }).start).toBe("2025-01-01");
    expect(resolve({ kind: "last-months", count: 2 })).toMatchObject({ start: "2026-10-01", end: "2026-11-30" });
    expect(resolvePeriod({ kind: "relative", preset: "year-to-date" }, "2026-04-10")).toMatchObject({
      start: "2026-01-01", end: "2026-04-10",
    });
  });

  it("compares calendar units or equal-length previous custom ranges and clamps leap dates for year-over-year", () => {
    const quarter = resolve({ kind: "quarter", year: 2026, quarter: 1 });
    expect(resolveComparison(quarter, "previous", reportingDate).baseline.start).toBe("2025-10-01");
    expect(resolveComparison(quarter, "year-over-year", reportingDate).baseline.end).toBe("2025-03-31");
    const custom = resolve({ kind: "range", start: "2026-03-02", end: "2026-03-04" });
    expect(resolveComparison(custom, "previous", reportingDate).baseline).toMatchObject({ start: "2026-02-27", end: "2026-03-01", days: 3 });
    const leap = resolve({ kind: "range", start: "2024-02-28", end: "2024-02-29" });
    expect(resolveComparison(leap, "year-over-year", reportingDate).baseline).toMatchObject({ start: "2023-02-28", end: "2023-02-28" });
  });

  it("rejects impossible, reversed, overlong relative and ambiguous dates", () => {
    expect(() => validateDate("2025-02-29")).toThrow("valid calendar date");
    expect(() => validateDate("2026-04-01T00:00:00Z")).toThrow();
    expect(() => resolve({ kind: "range", start: "2026-01-02", end: "2026-01-01" })).toThrow("before end");
    expect(() => resolve({ kind: "last-months", count: 25 })).toThrow("count");
    expect(() => resolve({ kind: "month", year: 2026, month: 0 })).toThrow("month");
    expect(() => resolve({ kind: "quarter", year: 2026, quarter: 5 })).toThrow("quarter");
    expect(() => resolve({ kind: "year", year: 2026, end: "2026-02-01" } as never)).toThrow("Unexpected period fields");
  });
});

describe("integer accounting calculations", () => {
  it("rounds signed ratios at the boundary and marks a zero or negative denominator unavailable", () => {
    expect(ratio(1, 32).valueBp).toBe(313);
    expect(ratio(-1, 32).valueBp).toBe(-313);
    expect(ratio(0, 10).valueBp).toBe(0);
    expect(ratio(0, 0)).toEqual({ valueBp: null, reason: "non_positive_denominator" });
    expect(ratio(10, -1).valueBp).toBeNull();
    expect(() => ratio(Number.MAX_SAFE_INTEGER + 1, 1)).toThrow("safe integer");
  });

  it("subtracts unrounded margin ratios, preserves a negative profit and suppresses a missing baseline", () => {
    const target = financials(64, 61);
    const baseline = financials(32, 31);
    expect(target.margin.valueBp).toBe(469);
    expect(baseline.margin.valueBp).toBe(313);
    expect(financialComparison(target, baseline, false).changes?.marginChangeBp.valueBp).toBe(156);
    const near = financialComparison(financials(30_001, 20_000), financials(30_005, 20_000), false);
    expect(near.changes?.marginChangeBp.valueBp).toBe(-1);
    expect(financials(0, 100)).toMatchObject({ profitPence: -100, margin: { valueBp: null } });
    expect(financialComparison(target, null, false)).toMatchObject({ target, changes: null, baselineUnavailable: "outside_coverage" });
  });

  it("classifies favorability by measure and keeps a zero budget", () => {
    expect(budgetMeasure(90, 100, "expense").variance).toMatchObject({ favorablePence: 10, direction: "favorable" });
    expect(budgetMeasure(90, 100, "revenue").variance).toMatchObject({ favorablePence: -10, direction: "unfavorable" });
    expect(budgetMeasure(5, 0, "revenue")).toMatchObject({ budgetPence: 0, variance: { relative: { valueBp: null } } });
    expect(budgetMeasure(-5, "missing_budget_rows", "profit")).toEqual({
      actualPence: -5, budgetPence: null, reason: "missing_budget_rows", variance: null,
    });
  });
});

it("validates the public overview query without silently selecting a replacement period", () => {
  const parsed = parseOverviewRequest(new URLSearchParams("period=2025-Q4&asOf=2025-11-12&comparison=year-over-year&customerLimit=3"));
  expect(parsed).toEqual({ period: { kind: "quarter", year: 2025, quarter: 4 }, asOf: "2025-11-12", comparison: "year-over-year", customerLimit: 3 });
  for (const query of ["period=2026&period=2025", "sort=revenue", "period=2025-13", "start=2025-01-01", "period=2025&start=2025-01-01&end=2025-01-02", "asOf=", "customerLimit=0"]) {
    expect(() => parseOverviewRequest(new URLSearchParams(query)), query).toThrow();
  }
});
