import type { OverviewInput, PeriodInput, RelativePreset } from "../shared/analytics";
import { AnalyticsInputError, resolvePeriod, validateDate, validateLimit } from "./analytics/periods";
import { demo } from "../shared/demo";

const recognizedKeys = new Set(["period", "start", "end", "comparison", "asOf", "customerLimit"]);
const relativePresets = new Set<string>([
  "today", "year-to-date", "this-month", "last-month", "this-quarter", "last-quarter", "this-year", "last-year",
]);

function parsePeriod(params: URLSearchParams): PeriodInput {
  const preset = params.get("period");
  const start = params.get("start");
  const end = params.get("end");
  if (start !== null || end !== null) {
    if (preset !== null || start === null || end === null) {
      throw new AnalyticsInputError("Supply a period preset or both start and end.");
    }
    return { kind: "range", start, end };
  }
  if (preset === null) return { kind: "relative", preset: "this-year" };
  if (preset.trim() !== preset) throw new AnalyticsInputError("Period presets cannot contain surrounding whitespace.");
  if (relativePresets.has(preset)) return { kind: "relative", preset: preset as RelativePreset };
  const lastMonths = /^last-([1-9][0-9]?)-months$/.exec(preset);
  if (lastMonths) return { kind: "last-months", count: Number(lastMonths[1]) };
  const calendar = /^([0-9]{4})(?:-(?:Q([1-4])|([0-9]{2})))?$/.exec(preset);
  if (!calendar) throw new AnalyticsInputError("Invalid period. Use YYYY, YYYY-Qn, YYYY-MM, a relative preset or start and end.");
  const [, year, quarter, month] = calendar;
  if (quarter) return { kind: "quarter", year: Number(year), quarter: Number(quarter) };
  if (month) return { kind: "month", year: Number(year), month: Number(month) };
  return { kind: "year", year: Number(year) };
}

export function parseOverviewRequest(params: URLSearchParams): OverviewInput {
  const seen = new Set<string>();
  for (const name of params.keys()) {
    if (!recognizedKeys.has(name) || seen.has(name)) throw new AnalyticsInputError("Unexpected or repeated query parameter.");
    seen.add(name);
  }
  const period = parsePeriod(params);
  // Validate before opening D1. The service resolves again against the ready snapshot.
  resolvePeriod(period, demo.reportingDate);
  const comparison = params.get("comparison");
  if (comparison !== null && comparison !== "previous" && comparison !== "year-over-year") {
    throw new AnalyticsInputError("comparison must be previous or year-over-year.");
  }
  const asOf = params.get("asOf");
  const limit = params.get("customerLimit");
  if (limit !== null && (limit.trim() !== limit || !/^[1-9][0-9]?$/.test(limit))) {
    throw new AnalyticsInputError("customerLimit must be an integer from 1 to 20.");
  }
  return {
    period,
    comparison: comparison ?? undefined,
    asOf: asOf === null ? undefined : validateDate(asOf, "asOf"),
    customerLimit: limit === null ? undefined : validateLimit(Number(limit), 20),
  };
}
