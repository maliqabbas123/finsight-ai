export type PeriodInput =
  | { kind: "month"; year: number; month: number }
  | { kind: "quarter"; year: number; quarter: number }
  | { kind: "year"; year: number }
  | { kind: "range"; start: string; end: string }
  | { kind: "relative"; preset: RelativePreset }
  | { kind: "last-months"; count: number };

export type RelativePreset = "today" | "year-to-date" | "this-month" | "last-month"
  | "this-quarter" | "last-quarter" | "this-year" | "last-year";

export type Period = {
  kind: "month" | "quarter" | "year" | "range";
  start: string;
  end: string;
  endExclusive: string;
  days: number;
};

export type ComparisonInput = "previous" | "year-over-year" | PeriodInput;
export type ComparisonScope = { period: Period; baseline: Period; basis: "previous" | "year-over-year" | "explicit" };
export type MonthBucket = { month: string; start: string; end: string; partial: boolean };

export type Dataset = {
  company: string;
  synthetic: true;
  version: string;
  digest: string;
  coverageStart: string;
  coverageEnd: string;
  reportingDate: string;
};

export type SourceEntity = "sales_invoices" | "invoice_line_items" | "customers" | "service_lines"
  | "expenses" | "expense_categories" | "payments" | "payment_allocations"
  | "monthly_revenue_budgets" | "monthly_expense_budgets";

export type Report<Scope, Data> = {
  scope: Scope;
  provenance: {
    dataset: Dataset; sources: readonly SourceEntity[]; calculations: readonly string[]; limitations: readonly string[];
  };
  currency: "GBP";
  monetaryUnit: "pence";
} & ({ status: "available"; data: Data } | { status: "unavailable"; reason: "outside_coverage" });

export type Ratio = { valueBp: number; reason: null } | { valueBp: null; reason: "non_positive_denominator" };
export type MetricDefinition = { id: string; label: string; unit: "pence" | "basis_points"; formula: string };

export const operatingMetrics = {
  revenuePence: { id: "revenue", label: "Invoiced revenue", unit: "pence", formula: "Sum of invoice line net amounts by invoice issue date." },
  expensesPence: { id: "operating_expenses", label: "Operating expenses", unit: "pence", formula: "Sum of expenses by recognition date." },
  profitPence: { id: "operating_profit", label: "Operating profit", unit: "pence", formula: "Invoiced revenue minus operating expenses." },
  margin: { id: "operating_margin", label: "Operating margin", unit: "basis_points", formula: "Operating profit divided by positive invoiced revenue." },
} as const satisfies Record<string, MetricDefinition>;

export const accountingLimitations = [
  "Amounts exclude VAT. VAT collection and liability are outside the demo ledger.",
  "Operating profit excludes tax, financing, depreciation and other statutory adjustments.",
  "Credit notes, refunds, bad-debt adjustments, prepayments and currency conversion are outside the demo ledger.",
] as const;

export type Financials = { revenuePence: number; expensesPence: number; profitPence: number; margin: Ratio };
export type Dimension = { id: string; label: string };
export type BreakdownLine = Dimension & { amountPence: number };
export type MonthlyFinancials = MonthBucket & Financials;
export type ProfitAndLoss = {
  totals: Financials;
  revenueLines: BreakdownLine[];
  expenseLines: BreakdownLine[];
  months: Array<MonthlyFinancials & { revenueLines: BreakdownLine[]; expenseLines: BreakdownLine[] }> | null;
};
export type Change = { deltaPence: number; relative: Ratio };
export type FinancialComparison = {
  target: Financials;
  baseline: Financials | null;
  baselineUnavailable: "outside_coverage" | null;
  changes: { revenue: Change; expenses: Change; profit: Change; marginChangeBp: Ratio } | null;
  warning: "unequal_period_lengths" | null;
};
export type ProfitBridge = {
  targetProfitPence: number;
  baselineProfitPence: number;
  profitChangePence: number;
  contributions: Array<Dimension & { kind: "revenue" | "expense"; baselinePence: number; targetPence: number; contributionPence: number }>;
  warning: "unequal_period_lengths" | null;
};
export type RevenueRank = Dimension & { reference: string; rank: number | null; revenuePence: number; companyShare: Ratio };
export type RevenueRanking = { companyRevenuePence: number; customers: RevenueRank[] };
export type Concentration = {
  companyRevenuePence: number;
  topCustomer: RevenueRank | null;
  topRevenuePence: number;
  topShare: Ratio;
  customerCount: number;
};

export type AgingBucket = { id: "current" | "1-30" | "31-60" | "61-90" | "91+"; label: string; count: number; balancePence: number };
export type OpenInvoice = {
  invoiceId: string; invoiceNumber: string; customerId: string; customerName: string;
  issuedOn: string; dueOn: string; daysOverdue: number; facePence: number; allocatedPence: number; balancePence: number;
};
export type Receivables = {
  outstandingPence: number; outstandingCount: number;
  overduePence: number; overdueCount: number;
  buckets: AgingBucket[];
  invoices: OpenInvoice[] | null;
};

export type BudgetReason = "partial_calendar_month" | "missing_budget_rows";
export type BudgetMeasure = {
  actualPence: number;
} & (
  | { budgetPence: null; reason: BudgetReason; variance: null }
  | { budgetPence: number; reason: null; variance: { favorablePence: number; direction: "favorable" | "unfavorable" | "on_budget"; relative: Ratio } }
);
export type BudgetPerformance = {
  revenue: BudgetMeasure; expenses: BudgetMeasure; operatingProfit: BudgetMeasure;
  revenueLines: Array<Dimension & BudgetMeasure>; expenseLines: Array<Dimension & BudgetMeasure>;
};

export type OverviewInput = {
  period: PeriodInput;
  comparison?: "previous" | "year-over-year";
  asOf?: string;
  customerLimit?: number;
};
export type OverviewData = {
  kpis: Financials;
  metricDefinitions: typeof operatingMetrics;
  comparison: Report<ComparisonScope, FinancialComparison>;
  monthlyPerformance: MonthlyFinancials[];
  expenseBreakdown: Array<BreakdownLine & { share: Ratio }>;
  customerRanking: RevenueRanking;
  budget: BudgetPerformance;
  receivables: Report<{ asOf: string }, Receivables>;
};
export type OverviewReport = Report<{ period: Period; asOf: string; customerLimit: number }, OverviewData>;
