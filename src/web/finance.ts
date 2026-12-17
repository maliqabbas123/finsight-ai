import type { MetricUnit } from "../shared/assistant";
import { demo } from "../shared/demo";

const pounds = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const longMonth = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export const dateLabel = (value: string) => day.format(new Date(value));
export const monthLabel = (value: string) => month.format(new Date(value + "-01"));
export const questionDate = (value: string) => longDay.format(new Date(value));
export const rangeLabel = (start: string, end: string) => start === end ? dateLabel(start) : dateLabel(start) + " – " + dateLabel(end);
export const money = (pence: number | null) => pence === null ? "Unavailable" : pounds.format(pence / 100);
export const signed = (n: number, formatted: string) => n > 0 ? "+" + formatted : formatted.replace(/^-/, "−");

export function valueLabel(value: number | null, unit: MetricUnit) {
  if (value === null) return "Unavailable";
  if (unit === "pence") return money(value);
  if (unit === "basis_points") return number.format(value / 100) + "%";
  if (unit === "percentage_point_basis_points") return number.format(value / 100) + " pp";
  return number.format(value);
}

export function axisLabel(value: number, unit: MetricUnit) {
  if (unit !== "pence" || Math.abs(value) < 100_000) return valueLabel(value, unit);
  return (value < 0 ? "−" : "") + "£" + number.format(Math.abs(value) / 100_000) + "k";
}

export const defaultScope = "2026";
export type Comparison = "previous" | "year-over-year";
export type OverviewFilters = { period: string; start: string; end: string; comparison: Comparison; asOf: string };
export const years = ["2026", "2025"];
export const quarters = years.flatMap((year) => [4, 3, 2, 1].map((quarter) => year + "-Q" + quarter));
export const months = years.flatMap((year) => Array.from({ length: 12 }, (_, index) => year + "-" + String(12 - index).padStart(2, "0")));
const presets = new Set([...years, ...quarters, ...months]);

function validDay(value: string | null): value is string {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= demo.coverageStart && value <= demo.coverageEnd &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function readFilters(params: URLSearchParams): OverviewFilters {
  const period = params.get("period");
  const start = params.get("start");
  const end = params.get("end");
  const asOf = params.get("asOf");
  const custom = validDay(start) && validDay(end) && start <= end;
  return {
    period: custom ? "custom" : (period && presets.has(period) ? period : defaultScope),
    start: custom ? start : demo.coverageStart,
    end: custom ? end : demo.coverageEnd,
    comparison: params.get("comparison") === "year-over-year" ? "year-over-year" : "previous",
    asOf: validDay(asOf) ? asOf : "",
  };
}

export function overviewParams(filters: OverviewFilters) {
  const params = new URLSearchParams({ comparison: filters.comparison });
  if (filters.period === "custom") {
    params.set("start", filters.start);
    params.set("end", filters.end);
  } else {
    params.set("period", filters.period);
  }
  if (filters.asOf) params.set("asOf", filters.asOf);
  return params;
}

export const financialPeriod = (filters: OverviewFilters) => filters.period === "custom" ? filters.start + ".." + filters.end : filters.period;
export function periodPhrase(period: string) {
  const [start, end] = period.split("..");
  if (end) return "from " + questionDate(start) + " through " + questionDate(end);
  return "for " + (months.includes(period) ? longMonth.format(new Date(period + "-01")) : period.replace("-Q", " Q"));
}

export function reportDate(value: string) {
  const [start, end, extra] = value.split(/\.\.| to /);
  if (!extra && validDay(start)) {
    if (!end) return dateLabel(start);
    if (validDay(end)) return rangeLabel(start, end);
  }
  return months.includes(value) ? monthLabel(value) : value;
}

export const reportMonth = (value: string) => months.includes(value) ? longMonth.format(new Date(value + "-01")) : reportDate(value);
export const financialText = (value: string) => value.replace(/\b\d{4}-\d{2}-\d{2}(?:(?: to |\.\.)\d{4}-\d{2}-\d{2})?\b/g, reportDate);
export function periodDisplay(period: string) {
  const [start, end] = period.split("..");
  if (end && validDay(start) && validDay(end)) return rangeLabel(start, end);
  return months.includes(period) ? monthLabel(period) : period.replace("-Q", " Q");
}

export function askLink(question: string, period: string) {
  return "/ask?" + new URLSearchParams({ question, period });
}

export function validatedScope(value: string | null) {
  if (!value) return;
  const [start, end, extra] = value.split("..");
  if (presets.has(value) || (!extra && validDay(start) && validDay(end) && start <= end)) return value;
}
