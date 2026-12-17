import type { OverviewInput, PeriodInput } from "../shared/analytics";
import { AnalyticsInputError, parsePeriodText, resolvePeriod, validateDate, validateLimit } from "./analytics/periods";
import { demo } from "../shared/demo";

const recognizedKeys = new Set(["period", "start", "end", "comparison", "asOf", "customerLimit"]);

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
  const parsed = parsePeriodText(preset);
  if (parsed.kind === "range") throw new AnalyticsInputError("Supply start and end for an explicit range.");
  return parsed;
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
