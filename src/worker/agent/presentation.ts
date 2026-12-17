import type { ComparisonInput } from "../../shared/analytics";
import type { AssistantScope } from "../../shared/assistant";
import { monthBuckets, parsePeriodText, resolveComparison, resolvePeriod } from "../analytics/periods";
import type { Conversation } from "./context";
import { mentionedPeriods, sameDates } from "./question-periods";
import type { Dimensions, ToolName, ToolResult } from "./tools";

type ReportDomain = { label: string; tools: readonly ToolName[]; facts: readonly string[]; table: string; chart: string };
const domains = {
  summary: { label: "Financial summary", tools: ["get_financial_summary", "get_profit_and_loss"], facts: ["profit", "revenue", "expenses", "margin"], table: "summary", chart: "operating-totals" },
  pnl: { label: "Profit and loss", tools: ["get_profit_and_loss"], facts: ["profit", "revenue", "expenses"], table: "pnl", chart: "operating-totals" },
  serviceRevenue: { label: "Service-line revenue", tools: ["get_profit_and_loss"], facts: ["service-1"], table: "service-revenue", chart: "service-revenue" },
  revenueTrend: { label: "Revenue trend", tools: ["get_revenue_trend"], facts: ["month-1"], table: "monthly", chart: "trend" },
  expenses: { label: "Expense breakdown", tools: ["get_expense_breakdown"], facts: ["expense-1"], table: "expenses", chart: "expense-mix" },
  comparison: { label: "Period comparison", tools: ["compare_financial_periods"], facts: ["profit-change", "revenue-change", "expenses-change"], table: "comparison", chart: "period-comparison" },
  drivers: { label: "Profit drivers", tools: ["analyze_profit_drivers"], facts: ["profit-change"], table: "bridge", chart: "drivers" },
  customers: { label: "Customer revenue", tools: ["get_customer_revenue"], facts: ["customer-1|company-revenue"], table: "ranking", chart: "customer-revenue" },
  concentration: { label: "Customer concentration", tools: ["get_revenue_concentration"], facts: ["top-share"], table: "concentration", chart: "concentration-share" },
  open: { label: "Outstanding invoices", tools: ["get_outstanding_invoices"], facts: ["outstanding"], table: "invoices", chart: "aging-bars" },
  overdue: { label: "Overdue invoices", tools: ["get_overdue_invoices"], facts: ["overdue"], table: "invoices", chart: "overdue-bars" },
  // List filters change the invoice rows only. All three tools return full aging buckets at the same scope.
  aging: { label: "Receivables aging", tools: ["get_overdue_invoices", "get_outstanding_invoices", "get_receivables_aging"], facts: ["outstanding"], table: "aging", chart: "aging-bars" },
  budget: { label: "Budget variance", tools: ["compare_budget_vs_actual"], facts: ["profit-variance", "revenue-variance", "expenses-variance"], table: "budget", chart: "budget-comparison" },
  margin: { label: "Monthly operating margin", tools: ["get_operating_margin_trend", "get_profit_and_loss"], facts: ["margin-1"], table: "performance", chart: "margin-trend" },
} as const satisfies Record<string, ReportDomain>;

type Domain = keyof typeof domains;
type Scope = Pick<AssistantScope, "period" | "baseline" | "asOf" | "topN"> & {
  customerId?: string | null; serviceLineId?: string | null; categoryId?: string | null;
};
export type ReportNeed = { domain: Domain; scope: Scope; facts: readonly string[]; table: boolean; chart: boolean; invalidScope: boolean };
export type ReportIntent = {
  needs: ReportNeed[]; scopedProfitability: boolean; unresolved: boolean; table: boolean; chart: boolean;
  needsDetailSelection: boolean;
};

const tables = /\b(?:tables?|tabulat\w+)\b/i;
const charts = /\b(?:charts?|graphs?|plots?|visuali[sz]\w+)\b/i;
const trend = /\b(?:monthly|month[- ]by[- ]month|by month|each month|(?:over|through) time|trend\w*)\b/i;
const profit = /\b(?:profitable|profitability|profit|margins?|p\s*&\s*l|income statement|operating earnings)\b/i;
const receivables = new Set<Domain>(["open", "overdue", "aging"]);
const words = (text: string) => " " + text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
const contains = (text: string, label: string) => words(text).includes(words(label));

function scopedProfitability(text: string, dimensions: Dimensions, question: string) {
  if (!profit.test(text)) return false;
  const entityIn = (input: string) => [...dimensions.customers, ...dimensions.serviceLines].some(({ label }) => contains(input, label));
  const dimension = /\b(?:customers?|clients?|accounts?|service (?:lines?|categories)|services?)\b/i;
  return dimension.test(text) || entityIn(text) ||
    (/\b(?:it|its|they|their|that (?:customer|service))\b/i.test(text) && (dimension.test(question) || entityIn(question)));
}

function selectDomains(text: string, dimensions: Dimensions): Domain[] {
  const keys: Domain[] = [];
  const aging = /\b(?:aging|ageing|aged receivables|aging buckets?)\b/i.test(text);
  if (/\b(?:overdue|past[\s-]due|late invoices?)\b/i.test(text)) keys.push("overdue");
  if (/\b(?:outstanding|open|unpaid)\s+(?:sales\s+)?(?:invoices?|balances?|receivables)\b/i.test(text)) keys.push("open");
  if (aging || (!keys.length && /\b(?:receivables|unpaid invoices?|open balances?)\b/i.test(text))) keys.push("aging");
  if (keys.length) return keys;
  if (/\b(?:budget\w*|planned spend)\b/i.test(text)) return ["budget"];
  if (/\b(?:drivers?|contributors?|contributions?|contributed)\b/i.test(text) &&
      /\b(?:profit|change|movement|drivers?)\b/i.test(text)) return ["drivers"];
  if (/\b(?:p\s*&\s*l|profit and loss|income statement)\b/i.test(text)) return ["pnl"];
  if (/\b(?:compar\w+|versus|vs\.?|year[- ]over[- ]year|year[- ]on[- ]year|yoy)\b/i.test(text) && !trend.test(text)) return ["comparison"];
  if (/\b(?:concentration|revenue share)\b|(?:%|\b(?:share|fraction|portion|percent(?:age)?))\s+of\s+(?:\w+\s+){0,2}(?:revenue|sales)\b/i.test(text)) return ["concentration"];
  if (trend.test(text) && /\b(?:margins?|operating profit)\b/i.test(text)) return ["margin"];
  if (trend.test(text) && /\b(?:revenue|sales|turnover)\b/i.test(text)) return ["revenueTrend"];
  if (/\b(?:expenses?|spend|costs?)\b/i.test(text) && /\b(?:categor\w+|breakdown|mix|largest|biggest|top)\b/i.test(text)) return ["expenses"];
  if (/\b(?:revenue|sales)\b/i.test(text) && /\b(?:by|per|across) service lines?\b/i.test(text)) return ["serviceRevenue"];
  if ((/\b(?:customers?|clients?)\b/i.test(text) && /\b(?:revenue|sales|ranking|rank|top|highest)\b/i.test(text)) ||
      (/\b(?:revenue|sales|turnover|invoiced)\b/i.test(text) && dimensions.customers.some(({ label }) => contains(text, label)))) return ["customers"];
  if (/\b(?:revenue|sales|turnover)\b/i.test(text) && dimensions.serviceLines.some(({ label }) => contains(text, label))) return ["revenueTrend"];
  return /\b(?:profit\w*|revenue|turnover|expenses?|costs?|spend(?:ing)?|operating margin|financial summary|financial performance)\b/i.test(text) ? ["summary"] : [];
}

function splitQuestion(question: string, dimensions: Dimensions) {
  const classified = (text: string) => selectDomains(text, dimensions).length || profit.test(text) ||
    /^(?:what|how|which|show|tell|estimate|calculate|forecast|identify|explain)\b/i.test(text.trim());
  const punctuated = question.replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.(?=\s)/gi, "$1");
  return punctuated.split(/[?!;\n]+|(?<!\.)\.(?!\.)\s+/).filter((sentence) => sentence.trim()).flatMap((sentence) => {
    const pieces = sentence.split(/(?:,\s*|\s+)(?:and(?:\s+then)?|also|plus|as well as|while|along with)\s+/i);
    const clauses: string[] = [];
    for (const piece of pieces) {
      if (clauses.length && (!classified(piece) || !classified(clauses.at(-1)!))) clauses[clauses.length - 1] += " and " + piece;
      else clauses.push(piece);
    }
    return clauses.map((clause, index) => {
      // In "revenue and profitability by customer", the trailing qualifier applies to both measures.
      const qualifier = /^\s*(?:operating )?(?:profit(?:ability)?|margins?)\s+((?:by|per|for|of|from)\s+.+)$/i.exec(clauses[index + 1] ?? "");
      return qualifier && /^(?:show |give |provide |report )?(?:invoiced )?(?:revenue|sales|turnover)$/i.test(clause.trim())
        ? clause + " " + qualifier[1] : clause;
    });
  });
}

function metricKeys(domain: Domain, text: string): readonly string[] {
  if (domain === "revenueTrend" && !trend.test(text)) return ["period-revenue"];
  const measures = [
    [/\b(?:revenue|sales|turnover)\b/i, "revenue"], [/\b(?:expenses?|costs?|spend|spending)\b/i, "expenses"],
    [/\b(?:profit|profitable|profitability)\b(?!\s+margins?\b)/i, "profit"], [/\bmargins?\b/i, "margin"],
  ] as const;
  const keys = measures.filter(([pattern]) => pattern.test(text)).map(([, key]) => key);
  if (keys.length) {
    if (domain === "summary") return keys;
    if (domain === "budget" && keys.some((key) => key !== "margin")) return keys.filter((key) => key !== "margin").map((key) => key + "-variance");
    if (domain === "comparison") return keys.map((key) => key + "-change");
  }
  return domains[domain].facts;
}

export function comparisonRole(question: string): "target" | "baseline" | undefined {
  const match = /^(.*) (?:for|over|during) (?:the )?(target|baseline) period(?: (?:in|of|from) (?:that|the (?:last|previous)) comparison)?[?.]?$/i.exec(question.trim());
  // Only resolve a role directly for a standalone monthly request. Other clauses and explicit dates
  // must still pass the normal interpretation and scope checks.
  if (!match || !/^(?:please )?(?:(?:can|could) you )?(?:(?:show|give)(?: me)? |list |plot |chart |what (?:was|were|are) )?(?:the )?(?:(?:monthly|month[- ]by[- ]month) operating (?:profit )?margins?(?: (?:breakdown|table|chart))?|operating (?:profit )?margins? (?:by month|month[- ]by[- ]month|for each month))$/i.test(match[1])) return;
  const role = match[2].toLowerCase();
  if (role === "target" || role === "baseline") return role;
}

function mentionedDimension(text: string, entries: Dimensions["customers"]) {
  const match = entries.filter(({ label }) => contains(text, label));
  if (match.length === 1) return match[0].id;
}

export function understandQuestion(question: string, dimensions: Dimensions, reportingDate: string,
  conversation: Pick<Conversation, "anchors" | "comparison">): ReportIntent {
  const clauses = splitQuestion(question, dimensions).map((text) => ({
    text, domains: selectDomains(text, dimensions), ...mentionedPeriods(text, reportingDate),
    unsupported: scopedProfitability(text, dimensions, question),
  }));
  const supported = clauses.filter(({ unsupported }) => !unsupported);
  const partialMonth = /\b(?:first|second|last) (?:half|week|days?) of\b/i;
  const allPeriods = clauses.flatMap(({ text, mentions }) => partialMonth.test(text) ? [] : mentions.map(({ period }) => period));
  const shared = allPeriods.length && allPeriods.every((period) => sameDates(period, allPeriods[0])) ? allPeriods[0] : undefined;
  const focus = conversation.anchors.findLast(({ period, metricKeys }) => period && metricKeys.length)?.period;
  const lastCutoff = conversation.anchors.findLast(({ asOf }) => asOf)?.asOf;
  const role = comparisonRole(question);
  const standaloneFormatting = supported.some(({ text, domains }) => !domains.length && (tables.test(text) || charts.test(text)));
  const allTables = /\b(?:in|as|with) tables\b/i.test(question) || (standaloneFormatting && tables.test(question));
  const allCharts = /\b(?:in|as|with) charts\b/i.test(question) || (standaloneFormatting && charts.test(question));
  const needs: ReportNeed[] = [];
  for (const { text, domains, mentions, invalid } of supported) {
    const referential = /\b(?:it|that|same period|earlier|previous|as before|compare|contributed)\b/i.test(text);
    for (const domain of domains) {
      // The bridge covers the comparison when a follow-up explicitly asks for its drivers.
      if (domain === "comparison" && !mentions.length && supported.some((other) =>
        other.text !== text && other.domains.includes("drivers") && !other.mentions.length)) continue;
      const comparison = domain === "comparison" || domain === "drivers";
      const relatedDriver = domain === "drivers" && supported.some((other) => other.domains.includes("comparison"));
      const inherited = role && domain === "margin"
        ? role === "target" ? conversation.comparison?.targetPeriod : conversation.comparison?.baselinePeriod
        : referential || relatedDriver ? focus : undefined;
      const period = partialMonth.test(text) ? undefined
        : mentions[0]?.period ?? shared ?? (inherited ? resolvePeriod(parsePeriodText(inherited), reportingDate) : undefined);
      const comparisonText = relatedDriver ? supported.map((clause) => clause.text).join(" ") : text;
      const basis: ComparisonInput | undefined = mentions[1]
        ? { kind: "range", start: mentions[1].period.start, end: mentions[1].period.end }
        : /\b(?:year[- ]over[- ]year|year[- ]on[- ]year|yoy|(?:a|one) year earlier|same period last year)\b/i.test(comparisonText)
          ? "year-over-year" : /\b(?:previous (?:period|year|quarter|month)|preceding period)\b/i.test(comparisonText) ? "previous" : undefined;
      const carriedBaseline = referential && conversation.comparison && period &&
        sameDates(period, resolvePeriod(parsePeriodText(conversation.comparison.targetPeriod), reportingDate))
        ? resolvePeriod(parsePeriodText(conversation.comparison.baselinePeriod), reportingDate) : undefined;
      const isSnapshot = receivables.has(domain);
      const cutoff = period?.days === 1 || (period && /\b(?:at the end of|as (?:at|of) (?:the )?end of)\b/i.test(text)) ? period.end : undefined;
      const customer = mentionedDimension(text, dimensions.customers) ??
        (/\b(?:their|its|that (?:customer|client))\b/i.test(text) ?
          conversation.anchors.findLast(({ customerId }) => customerId)?.customerId : undefined);
      const companyWide = /\b(?:company[- ]wide|all (?:customers|clients)|overall)\b/i.test(text);
      const scope: Scope = isSnapshot
        ? { asOf: cutoff ?? (!period ? (referential && lastCutoff ? lastCutoff : reportingDate) : undefined),
          customerId: companyWide ? null : customer ?? null }
        : {
          period, baseline: comparison && period ? basis ? resolveComparison(period, basis, reportingDate).baseline : carriedBaseline : undefined,
          customerId: domain === "customers" || domain === "revenueTrend" ? companyWide ? null : customer ?? null : undefined,
          serviceLineId: domain === "revenueTrend" || domain === "customers" ? mentionedDimension(text, dimensions.serviceLines) ?? null : undefined,
          categoryId: domain === "expenses" ? mentionedDimension(text, dimensions.expenseCategories) ?? null : undefined,
          topN: domain === "concentration" ? Number(/\btop\s+(\d{1,2})\b/i.exec(text)?.[1]) ||
            (/\b(?:top|largest|biggest)\s+(?:single\s+)?(?:customer|client)\b/i.test(text) ? 1 : undefined) : undefined,
        };
      const monthlyReport = domain === "margin" && /\bmargins?\b/i.test(text) && !tables.test(text) && !charts.test(text);
      const need = {
        domain, scope, facts: metricKeys(domain, text),
        invalidScope: invalid || mentions.length > (comparison ? 2 : 1) || (isSnapshot && !!period && !cutoff),
        table: allTables || tables.test(text) || monthlyReport || (domain === "margin" && /\bbreakdown\b/i.test(text)) ||
          domain === "serviceRevenue" ||
          ((domain === "overdue" || domain === "open") && /\b(?:list|show|which)\b/i.test(text)),
        chart: allCharts || charts.test(text) || monthlyReport,
      };
      const current = needs.find((existing) => existing.domain === domain &&
        JSON.stringify(existing.scope) === JSON.stringify(need.scope) && existing.invalidScope === need.invalidScope);
      if (current) {
        current.table ||= need.table;
        current.chart ||= need.chart;
        current.facts = [...new Set([...current.facts, ...need.facts])];
      } else needs.push(need);
    }
  }
  return { needs, scopedProfitability: clauses.some(({ unsupported }) => unsupported), table: tables.test(question), chart: charts.test(question),
    needsDetailSelection: supported.some(({ text, domains }) =>
      (domains.includes("budget") && [...dimensions.expenseCategories, ...dimensions.serviceLines].some(({ label }) => contains(text, label))) ||
      (/\b(?:top|first|largest)\s+[0-9]+\b/i.test(text) &&
        domains.some((domain) => domain === "customers" || domain === "expenses" || domain === "open" || domain === "overdue"))),
    unresolved: supported.some(({ text, domains }) =>
      /\b(?:net profit|statutory profit|cash flows?|cash balances?|bank balances?|forecast\w*|predict\w*|root causes?)\b/i.test(text) ||
      (!domains.length && !tables.test(text) && !charts.test(text) &&
        /\b(?:also|what|how|which|show|give|tell|identify|explain)\b/i.test(text))) };
}

export function domainLabel(need: ReportNeed) {
  return domains[need.domain].label;
}

export function supportsTool(need: ReportNeed, name: string, args: Record<string, string | number>) {
  return (domains[need.domain].tools as readonly string[]).includes(name) &&
    (need.domain !== "margin" || name !== "get_profit_and_loss" || args.groupBy === "month");
}

export function matchesScope(need: ReportNeed, actual: AssistantScope) {
  const expected = need.scope;
  return !need.invalidScope && (!expected.period || sameDates(actual.period, expected.period)) &&
    (!expected.baseline || sameDates(actual.baseline, expected.baseline)) &&
    (["asOf", "customerId", "serviceLineId", "categoryId", "topN"] as const).every((key) =>
      expected[key] === undefined || (expected[key] ?? undefined) === actual[key]);
}

export function compatibleNeeds(intent: ReportIntent | undefined, { name, args }: ToolResult["activity"]) {
  return intent?.needs.filter((need) => supportsTool(need, name, args)) ?? [];
}

export function scopedResults(intent: ReportIntent | undefined, results: ToolResult[]) {
  return results.filter(({ activity }) => {
    const compatible = compatibleNeeds(intent, activity);
    if (compatible.length) return compatible.some((need) => matchesScope(need, activity.scope));
    return !intent?.scopedProfitability && (!intent?.needs.some(scopeConfirmed) ||
      intent.needs.some((need) => matchesScope(need, activity.scope)));
  });
}

export function scopeConfirmed({ domain, scope, invalidScope }: ReportNeed) {
  return !invalidScope && (receivables.has(domain) ? !!scope.asOf : !!scope.period &&
    ((domain !== "comparison" && domain !== "drivers") || !!scope.baseline));
}

export function selectEvidence(need: ReportNeed, results: ToolResult[]) {
  const domain: ReportDomain = domains[need.domain];
  const candidates = results.filter(({ activity }) => supportsTool(need, activity.name, activity.args) && matchesScope(need, activity.scope));
  const available = domain.tools.flatMap((name) => candidates.filter(({ activity }) => activity.name === name && activity.status === "available"));
  if (!need.scope.period && !need.scope.asOf && new Set(available.map(({ activity: { scope } }) =>
    JSON.stringify([scope.period?.start, scope.period?.end, scope.asOf]))).size > 1) return {};
  const result = available[0] ?? candidates[0];
  if (!result) return {};
  const { activity, evidence } = result;
  const facts = need.facts.map((keys) => evidence.facts.find(({ id }) => keys.split("|").includes(id.slice(activity.id.length + 1))));
  const tableId = need.domain === "summary" && activity.name === "get_profit_and_loss" ? "pnl" : domain.table;
  const chartId = need.domain === "summary" && need.facts.length === 1 && need.facts[0] === "margin" ? "operating-margin" : domain.chart;
  const table = need.table ? evidence.tables.find(({ id }) => id === activity.id + "." + tableId) : undefined;
  const chart = need.chart ? evidence.charts.find(({ id }) => id === activity.id + "." + chartId) : undefined;
  const emptyList = tableId === "invoices" && evidence.facts.some(({ id, value }) => value === 0 &&
    id === activity.id + (need.domain === "overdue" ? ".overdue-count" : ".outstanding-count"));
  const monthlyMetrics = need.domain === "margin" ? evidence.facts.filter(({ id }) => /\.margin-\d+$/.test(id)) : [];
  const missingMonthlyValue = monthlyMetrics.some(({ value }) => value === null);
  const expectedMonths = need.domain === "margin" && activity.status === "available" && activity.scope.period
    ? monthBuckets(activity.scope.period).length : undefined;
  const completeSeries = expectedMonths === undefined || (monthlyMetrics.length === expectedMonths && !missingMonthlyValue &&
    (!table || table.rows.length === expectedMonths) && (!chart || chart.categories.length === expectedMonths));
  return { result, facts: facts.filter((fact) => fact !== undefined), table, chart,
    complete: completeSeries && facts.length > 0 && facts.every((fact) => fact?.value != null) &&
      (!need.table || !!table || emptyList) && (!need.chart || !!chart),
    unavailable: activity.status === "unavailable" || missingMonthlyValue || facts.some((fact) => fact?.value === null) };
}
