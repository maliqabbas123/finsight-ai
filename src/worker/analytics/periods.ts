import type { ComparisonInput, ComparisonScope, Dataset, MonthBucket, Period, PeriodInput, RelativePreset } from "../../shared/analytics";

export class AnalyticsInputError extends Error {
  readonly name = "AnalyticsInputError";
}

const dayMs = 86_400_000;
const dateString = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (date: string, days: number) => dateString(new Date(Date.parse(date) + days * dayMs));
const monthStart = (year: number, month: number) => dateString(new Date(Date.UTC(year, month - 1, 1)));

export function validateDate(date: string, name = "date"): string {
  if (typeof date !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) || date < "1000-01-01" || date > "9998-12-31" ||
      !Number.isFinite(Date.parse(date)) || dateString(new Date(date)) !== date) {
    throw new AnalyticsInputError(`${name} must be a valid calendar date (YYYY-MM-DD).`);
  }
  return date;
}

function integer(value: number, min: number, max: number, name: string) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new AnalyticsInputError(`${name} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

export const validateLimit = (limit: number, max: number) => integer(limit, 1, max, "limit");

export function validateId(id: string | undefined, name: string) {
  if (id !== undefined && (typeof id !== "string" || id.trim() !== id || !/^[a-z0-9][a-z0-9-]{0,49}$/.test(id))) {
    throw new AnalyticsInputError(`${name} must be a ledger ID.`);
  }
}

function makePeriod(kind: Period["kind"], start: string, endExclusive: string): Period {
  return { kind, start, end: addDays(endExclusive, -1), endExclusive, days: (Date.parse(endExclusive) - Date.parse(start)) / dayMs };
}

const calendarPeriod = (kind: Period["kind"], year: number, month: number, length: number) =>
  makePeriod(kind, monthStart(year, month), monthStart(year, month + length));

function fields(value: object, allowed: string[]) {
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new AnalyticsInputError("Unexpected period fields.");
  }
}

export function resolvePeriod(input: PeriodInput, reportingDate: string): Period {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new AnalyticsInputError("A period specification is required.");
  }
  switch (input.kind) {
    case "month":
      fields(input, ["kind", "year", "month"]);
      return calendarPeriod("month", integer(input.year, 1000, 9998, "year"), integer(input.month, 1, 12, "month"), 1);
    case "quarter":
      fields(input, ["kind", "year", "quarter"]);
      return calendarPeriod("quarter", integer(input.year, 1000, 9998, "year"), 3 * (integer(input.quarter, 1, 4, "quarter") - 1) + 1, 3);
    case "year":
      fields(input, ["kind", "year"]);
      return calendarPeriod("year", integer(input.year, 1000, 9998, "year"), 1, 12);
    case "range": {
      fields(input, ["kind", "start", "end"]);
      const start = validateDate(input.start, "start");
      const end = validateDate(input.end, "end");
      if (start > end) throw new AnalyticsInputError("Start must be on or before end.");
      return makePeriod("range", start, addDays(end, 1));
    }
    case "last-months": {
      fields(input, ["kind", "count"]);
      const [year, month] = dateParts(validateDate(reportingDate));
      return makePeriod("range", monthStart(year, month - integer(input.count, 1, 24, "count")), monthStart(year, month));
    }
    case "relative": {
      fields(input, ["kind", "preset"]);
      const asOf = validateDate(reportingDate);
      const [year, month] = dateParts(asOf);
      switch (input.preset) {
        case "today": return makePeriod("range", asOf, addDays(asOf, 1));
        case "year-to-date": return makePeriod("range", monthStart(year, 1), addDays(asOf, 1));
        case "this-month":
        case "last-month": return calendarPeriod("month", year, month - (input.preset === "last-month" ? 1 : 0), 1);
        case "this-quarter":
        case "last-quarter": return calendarPeriod("quarter", year, Math.floor((month - 1) / 3) * 3 + 1 - (input.preset === "last-quarter" ? 3 : 0), 3);
        case "this-year":
        case "last-year": return calendarPeriod("year", year - (input.preset === "last-year" ? 1 : 0), 1, 12);
      }
    }
  }
  throw new AnalyticsInputError("Unsupported period specification.");
}

const dateParts = (date: string) => date.split("-").map(Number);

const relativePresets = new Set<string>([
  "today", "year-to-date", "this-month", "last-month", "this-quarter", "last-quarter", "this-year", "last-year",
]);

export function parsePeriodText(text: string): PeriodInput {
  if (relativePresets.has(text)) return { kind: "relative", preset: text as RelativePreset };
  const recent = /^last-([1-9][0-9]?)-months$/.exec(text);
  if (recent && recent[0] === text) return { kind: "last-months", count: Number(recent[1]) };
  const range = /^([0-9-]{10})\.\.([0-9-]{10})$/.exec(text);
  if (range && range[0] === text) return { kind: "range", start: range[1], end: range[2] };
  const calendar = /^([0-9]{4})(?:-(?:Q([1-4])|([0-9]{2})))?$/.exec(text);
  if (!calendar || calendar[0] !== text) {
    throw new AnalyticsInputError("Invalid period. Use YYYY, YYYY-Qn, YYYY-MM, YYYY-MM-DD..YYYY-MM-DD, or a relative preset.");
  }
  const [, year, quarter, month] = calendar;
  if (quarter) return { kind: "quarter", year: Number(year), quarter: Number(quarter) };
  if (month) return { kind: "month", year: Number(year), month: Number(month) };
  return { kind: "year", year: Number(year) };
}

export function periodText(period: Period): string {
  if (period.kind === "month") return period.start.slice(0, 7);
  if (period.kind === "year") return period.start.slice(0, 4);
  if (period.kind === "quarter") return `${period.start.slice(0, 4)}-Q${Math.ceil(Number(period.start.slice(5, 7)) / 3)}`;
  return `${period.start}..${period.end}`;
}

export function resolveComparison(period: Period, input: ComparisonInput, reportingDate: string): ComparisonScope {
  const [year, month] = dateParts(period.start);
  const length = period.kind === "year" ? 12 : period.kind === "quarter" ? 3 : 1;
  if (input === "previous") {
    const baseline = period.kind === "range"
      ? makePeriod("range", addDays(period.start, -period.days), period.start)
      : calendarPeriod(period.kind, year, month - length, length);
    return { period, baseline, basis: input };
  }
  if (input === "year-over-year") {
    const priorDate = (date: string) => {
      const [year, month, day] = dateParts(date);
      const nextMonth = Date.parse(monthStart(year - 1, month + 1));
      return dateString(new Date(Math.min(Date.parse(monthStart(year - 1, month)) + (day - 1) * dayMs, nextMonth - dayMs)));
    };
    const baseline = period.kind === "range"
      ? makePeriod("range", priorDate(period.start), addDays(priorDate(period.end), 1))
      : calendarPeriod(period.kind, year - 1, month, length);
    return { period, baseline, basis: input };
  }
  return { period, baseline: resolvePeriod(input, reportingDate), basis: "explicit" };
}

export const withinCoverage = (start: string, end: string, dataset: Dataset) =>
  start >= dataset.coverageStart && end <= dataset.coverageEnd;

/** Called only after checking coverage, so the result is bounded by the dataset. */
export function monthBuckets(period: Period): MonthBucket[] {
  const buckets: MonthBucket[] = [];
  const [year, month] = dateParts(period.start);
  for (let offset = 0; monthStart(year, month + offset) < period.endExclusive; offset++) {
    const first = monthStart(year, month + offset);
    const last = addDays(monthStart(year, month + offset + 1), -1);
    const start = first < period.start ? period.start : first;
    const end = last > period.end ? period.end : last;
    buckets.push({ month: first.slice(0, 7), start, end, partial: start !== first || end !== last });
  }
  return buckets;
}
