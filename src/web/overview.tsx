import { ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesCombined, CircleDollarSign, Minus, Percent, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { BudgetMeasure, OverviewReport } from "../shared/analytics";
import { demo } from "../shared/demo";
import { askLink, dateLabel, financialPeriod, money, monthLabel, months, overviewParams, periodDisplay, periodPhrase, quarters, questionDate, rangeLabel, readFilters, signed, valueLabel, years } from "./finance";
import type { OverviewFilters } from "./finance";
import { AskLink, Disclosure, FinancialChart, Notice, Panel, ValueTable } from "./ui";

function DateControls({ filters, apply }: { filters: OverviewFilters; apply: (filters: OverviewFilters) => void }) {
  const [custom, setCustom] = useState(false);
  const [rangeError, setRangeError] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const start = String(values.get("start"));
    const end = String(values.get("end"));
    if (end < start) { setRangeError(true); return; }
    apply({ ...filters, period: "custom", start, end });
    setCustom(false);
  }

  return <div className="report-controls">
    <div className="controls-main">
      <label className="report-control">
        <span>Reporting period</span>
        <div className="select-field"><CalendarDays size={15} aria-hidden />
          <select value={custom ? "custom" : filters.period} onChange={(event) => {
            const period = event.target.value;
            setCustom(period === "custom");
            setRangeError(false);
            if (period !== "custom") apply({ ...filters, period });
          }}>
            <optgroup label="Years">{years.map((year) => <option key={year}>{year}</option>)}</optgroup>
            <optgroup label="Quarters">{quarters.map((quarter) => <option key={quarter} value={quarter}>{periodDisplay(quarter)}</option>)}</optgroup>
            <optgroup label="Months">{months.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}</optgroup>
            <option value="custom">Custom range</option>
          </select>
        </div>
      </label>
      <label className="report-control">
        <span>Compare with</span>
        <select className="field" value={filters.comparison} onChange={(event) =>
          apply({ ...filters, comparison: event.target.value === "year-over-year" ? "year-over-year" : "previous" })}>
          <option value="previous">Previous period</option>
          <option value="year-over-year">Same period last year</option>
        </select>
      </label>
      {filters.period === "custom" && !custom && <button className="button button-subtle edit-range" type="button" onClick={() => setCustom(true)}>Edit dates</button>}
    </div>
    {custom && <form className="range-form" onSubmit={submit} onChange={() => setRangeError(false)}>
      <label className="report-control"><span>From</span><input name="start" className="field" type="date" lang="en-GB" required
        defaultValue={filters.start} min={demo.coverageStart} max={demo.coverageEnd} /></label>
      <label className="report-control"><span>Through</span><input name="end" className="field" type="date" lang="en-GB" required
        defaultValue={filters.end} min={demo.coverageStart} max={demo.coverageEnd} aria-invalid={rangeError || undefined} /></label>
      <button className="button button-primary">Apply dates</button>
      <button className="button button-subtle" type="button" onClick={() => { setCustom(false); setRangeError(false); }}>Cancel</button>
      {rangeError && <p className="scope-warning" role="alert">The end date must be on or after the start date.</p>}
    </form>}
  </div>;
}

type Data = Extract<OverviewReport, { status: "available" }>["data"];

function Delta({ relative, margin = false, expenses = false, baseline }: {
  relative: number | null; margin?: boolean; expenses?: boolean; baseline?: string;
}) {
  if (relative === null) return <span className="kpi-foot muted">{baseline ? "Change unavailable" : "Comparison unavailable"}</span>;
  const positive = expenses ? relative < 0 : relative > 0;
  const tone = relative === 0 ? "neutral" : positive ? "favorable" : "unfavorable";
  const Icon = relative === 0 ? Minus : relative > 0 ? ArrowUpRight : ArrowDownRight;
  return <span className="kpi-foot"><span className={"delta " + tone} title={relative === 0 ? "No change" : positive ? "Favorable change" : "Unfavorable change"}>
    <Icon size={13} aria-hidden />{signed(relative, valueLabel(relative, margin ? "percentage_point_basis_points" : "basis_points"))}
    <span className="sr-only">{relative === 0 ? " No change" : positive ? " Favorable change" : " Unfavorable change"}</span>
  </span><span className="muted">vs baseline</span></span>;
}

function KPI({ data }: { data: Data }) {
  const comparison = data.comparison.status === "available" ? data.comparison.data : null;
  const changes = comparison?.changes;
  const baseline = comparison?.baseline ? rangeLabel(data.comparison.scope.baseline.start, data.comparison.scope.baseline.end) : undefined;
  const metrics = [
    { label: "Invoiced revenue", value: money(data.kpis.revenuePence), relative: changes?.revenue.relative.valueBp, icon: CircleDollarSign },
    { label: "Operating expenses", value: money(data.kpis.expensesPence), relative: changes?.expenses.relative.valueBp, icon: Wallet, expenses: true },
    { label: "Operating profit", value: money(data.kpis.profitPence), relative: changes?.profit.relative.valueBp, icon: ChartNoAxesCombined },
    { label: "Operating margin", value: valueLabel(data.kpis.margin.valueBp, "basis_points"), relative: changes?.marginChangeBp.valueBp, icon: Percent, margin: true },
  ];
  return <section className="kpi-strip" aria-label="Financial indicators">
    {metrics.map(({ label, value, relative, icon: Icon, expenses, margin }) => <div className="kpi-cell" key={label}>
      <span className="kpi-title"><Icon size={16} aria-hidden />{label}</span>
      <strong>{value}</strong>
      <Delta relative={relative ?? null} expenses={expenses} margin={margin} baseline={baseline} />
    </div>)}
  </section>;
}

const numeric = (label: string) => ({ label, numeric: true });

function Performance({ data, period }: { data: Data; period: string }) {
  const months = data.monthlyPerformance;
  const multipleYears = months[0]?.month.slice(0, 4) !== months.at(-1)?.month.slice(0, 4);
  const labels = months.map((row) => row.partial ? rangeLabel(row.start, row.end) : monthLabel(row.month));
  const tickLabels = months.map(({ month }) => multipleYears ? monthLabel(month).replace(" 20", " ’") : monthLabel(month).slice(0, -5));
  const comparison = data.comparison.scope.basis === "year-over-year" ? "the same period last year" : "the previous period";
  return <Panel title="Financial performance" description="Monthly revenue, expenses and operating profit"
    action={<AskLink href={askLink("What drove the change in operating profit " + periodPhrase(period) + " compared with " + comparison + "?", period)}>Analyse profit</AskLink>}>
    <div className="panel-body chart-body">
      <FinancialChart title="Monthly financial performance" labels={labels} tickLabels={tickLabels} height={280} unit="pence" series={[
        { label: "Revenue", values: months.map(({ revenuePence }) => revenuePence), kind: "bar" },
        { label: "Expenses", values: months.map(({ expensesPence }) => expensesPence), kind: "bar" },
        { label: "Operating profit", values: months.map(({ profitPence }) => profitPence), kind: "line" },
      ]} />
    </div>
    <Disclosure label="View monthly figures" icon>
      <ValueTable label="Monthly financial performance" columns={[{ label: "Period", period: true }, numeric("Revenue"), numeric("Expenses"), numeric("Operating profit"), numeric("Margin")]}
        rows={months.map((row, index) => [labels[index],
          money(row.revenuePence), money(row.expensesPence), money(row.profitPence), valueLabel(row.margin.valueBp, "basis_points")])} />
    </Disclosure>
  </Panel>;
}

function Expenses({ data, period }: { data: Data; period: string }) {
  return <Panel title="Expense breakdown" description="Operating expenses by category"
    action={<AskLink href={askLink("Break down operating expenses by category " + periodPhrase(period) + ".", period)}>Explore</AskLink>}>
    <ul className="expense-list">
      {data.expenseBreakdown.map((expense) => <li key={expense.id}>
        <div><span>{expense.label}</span><strong>{money(expense.amountPence)}</strong></div>
        <div className="expense-progress"><span aria-hidden><i style={{ width: Math.max(0, Math.min(100, (expense.share.valueBp ?? 0) / 100)) + "%" }} /></span>
          <small>{valueLabel(expense.share.valueBp, "basis_points")}</small></div>
      </li>)}
      {!data.expenseBreakdown.length && <li className="empty-data">No expenses in this period.</li>}
    </ul>
    <div className="panel-total"><span>Total operating expenses</span><strong>{money(data.kpis.expensesPence)}</strong></div>
  </Panel>;
}

function Customers({ data, period }: { data: Data; period: string }) {
  const customers = data.customerRanking.customers;
  const rows = (start: number, end?: number) => customers.slice(start, end).map((customer) => [
    customer.rank ?? "—", customer.label, money(customer.revenuePence), valueLabel(customer.companyShare.valueBp, "basis_points"),
  ]);
  const columns = [{ label: "Rank" }, { label: "Customer" }, numeric("Revenue"), numeric("Share")];
  return <Panel title="Customer revenue" description="Ranked by invoiced revenue"
    action={<AskLink href={askLink("What share of invoiced revenue came from the top five customers " + periodPhrase(period) + "?", period)}>Check concentration</AskLink>}>
    {customers[0] && <div className="concentration">
      <div><span className="muted">Top customer’s share of company revenue</span><strong>{customers[0].label}</strong></div>
      <strong className="concentration-value">{valueLabel(customers[0].companyShare.valueBp, "basis_points")}</strong>
    </div>}
    <ValueTable label="Top customer revenue" columns={columns} rows={rows(0, 5)} />
    {customers.length > 5 && <Disclosure label={"View " + (customers.length - 5) + " more customers"} icon>
      <ValueTable label="Remaining ranked customers" columns={columns} rows={rows(5)} />
    </Disclosure>}
  </Panel>;
}

function varianceValue(measure: BudgetMeasure) {
  if (measure.variance === null) return <span className="muted">Unavailable</span>;
  const variant = measure.variance.direction;
  return <span className={variant === "on_budget" ? "variance neutral" : "variance " + variant}>
    {signed(measure.variance.favorablePence, money(measure.variance.favorablePence))}<small>{variant === "on_budget" ? "On budget" : variant === "favorable" ? "Favorable" : "Unfavorable"}</small>
  </span>;
}

function Budget({ data, period }: { data: Data; period: string }) {
  const rows = [["Invoiced revenue", data.budget.revenue], ["Operating expenses", data.budget.expenses], ["Operating profit", data.budget.operatingProfit]] as const;
  return <Panel title="Actual versus budget" description="Variance shown by effect on operating profit"
    action={<AskLink href={askLink("Compare actual operating results with budget " + periodPhrase(period) + ".", period)}>Explain variance</AskLink>}>
    <ValueTable label="Actual versus budget" columns={[{ label: "Line item" }, numeric("Actual"), numeric("Budget"), numeric("Variance")]}
      rows={rows.map(([label, measure]) => [label, money(measure.actualPence), money(measure.budgetPence), varianceValue(measure)])} />
    {rows.some(([, measure]) => measure.reason) && <p className="panel-note">
      {rows.some(([, measure]) => measure.reason === "partial_calendar_month")
        ? "Budget comparisons require complete calendar months." : "Budget rows are missing for part of this scope."}
    </p>}
  </Panel>;
}

function Receivables({ data, filters, apply, period }: { data: Data; filters: OverviewFilters; apply: (filters: OverviewFilters) => void; period: string }) {
  const report = data.receivables;
  const cutoff = report.scope.asOf;
  return <Panel title="Outstanding receivables" description={"Invoice balances as of " + dateLabel(cutoff)}
    action={<AskLink href={askLink("As of " + questionDate(cutoff) + ", show overdue invoices and receivables aging in tables.", period)}>Inspect aging</AskLink>}>
    <div className="receivables-controls">
      <label className="report-control"><span>As of</span><input className="field" type="date" lang="en-GB" min={demo.coverageStart} max={demo.coverageEnd}
        value={filters.asOf || cutoff} onChange={(event) => {
          const asOf = event.target.value;
          if (!asOf || event.currentTarget.validity.valid) apply({ ...filters, asOf });
        }} /></label>
    </div>
    {report.status === "unavailable" ? <p className="panel-note">Receivables are unavailable for this date.</p> : <>
      <div className="receivables-totals">
        <div><span>Outstanding balance</span><strong>{money(report.data.outstandingPence)}</strong>
          <span className="balance-track" aria-hidden="true"><i style={{ width: report.data.outstandingPence > 0 ? "100%" : "0%" }} /></span>
          <small>{report.data.outstandingCount} open invoices</small></div>
        <div><span>Overdue balance</span><strong>{money(report.data.overduePence)}</strong>
          <span className="balance-track balance-overdue" aria-hidden="true"><i style={{ width: report.data.outstandingPence > 0
            ? (report.data.overduePence / report.data.outstandingPence * 100) + "%" : "0%" }} /></span>
          <small>{report.data.overdueCount} overdue invoices · included in outstanding</small></div>
      </div>
      <Disclosure label="View aging buckets" icon><ValueTable label="Receivables aging" columns={[{ label: "Age" }, numeric("Invoices"), numeric("Balance")]}
        rows={report.data.buckets.map((bucket) => [bucket.label, bucket.count, money(bucket.balancePence)])} /></Disclosure>
    </>}
  </Panel>;
}

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; report: OverviewReport };

export function OverviewReportView({ report, filters, apply }: {
  report: Extract<OverviewReport, { status: "available" }>;
  filters: OverviewFilters;
  apply: (filters: OverviewFilters) => void;
}) {
  const period = financialPeriod(filters);
  const comparison = report.data.comparison;
  return <>
    <div className="scope-caption">
      <span>{rangeLabel(report.scope.period.start, report.scope.period.end)}</span>
      <span>{comparison.status === "available" && comparison.data.baseline
        ? "Baseline · " + rangeLabel(comparison.scope.baseline.start, comparison.scope.baseline.end)
        : "Baseline outside ledger coverage"}</span>
      {comparison.status === "available" && comparison.data.warning && <span className="scope-warning">Periods differ in length</span>}
    </div>
    <KPI data={report.data} />
    <div className="overview-grid">
      <div className="overview-stack">
        <Performance data={report.data} period={period} />
        <Customers data={report.data} period={period} />
      </div>
      <div className="overview-stack">
        <Expenses data={report.data} period={period} />
        <Budget data={report.data} period={period} />
      </div>
      <div className="wide-panel"><Receivables data={report.data} filters={filters} apply={apply} period={period} /></div>
    </div>
    <footer className="overview-footer">Synthetic GBP ledger · Amounts exclude VAT · Accrual basis</footer>
  </>;
}

export function Overview() {
  const [filters, setFilters] = useState(() => readFilters(new URLSearchParams(window.location.search)));
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [retry, setRetry] = useState(0);
  const query = overviewParams(filters).toString();
  const period = financialPeriod(filters);
  useEffect(() => {
    const pop = () => { setLoad({ state: "loading" }); setFilters(readFilters(new URLSearchParams(window.location.search))); setRetry((value) => value + 1); };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/overview?" + query, { signal: controller.signal }).then(async (response) => {
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setLoad({ state: "error", message: response.status === 503
          ? "The synthetic dataset is still loading or unavailable."
          : response.status === 400 ? "Check the reporting dates and try again." : "The reporting API could not load this period." });
        return;
      }
      const report = await response.json() as OverviewReport;
      if (!controller.signal.aborted) setLoad({ state: "ready", report });
    }).catch(() => {
      if (!controller.signal.aborted) setLoad({ state: "error", message: "The reporting API could not be reached." });
    });
    return () => controller.abort();
  }, [query, retry]);

  function apply(next: OverviewFilters) {
    const params = overviewParams(next).toString();
    if (params === query) return;
    history.pushState(null, "", "/overview?" + params);
    setLoad({ state: "loading" });
    setFilters(next);
  }

  const report = load.state === "ready" ? load.report : null;
  return <div className="workspace overview">
    <div className="page-heading">
      <div><h1>Financial Overview</h1><p>Accrual reporting · GBP</p></div>
      <a className="button button-primary" href={askLink("Summarise financial performance " + periodPhrase(period) + ".", period)}>Ask about this period <ArrowRight size={16} aria-hidden /></a>
    </div>
    <DateControls filters={filters} apply={apply} />
    {load.state === "loading" && <div className="overview-loading" aria-busy="true" role="status">Loading financial overview…</div>}
    {load.state === "error" && <Notice title="Overview is unavailable" action={<button className="button" onClick={() => {
      setLoad({ state: "loading" }); setRetry((value) => value + 1);
    }}>Retry</button>}>{load.message}</Notice>}
    {report?.status === "unavailable" && <Notice title="No data for this period">Select a period within the synthetic ledger’s coverage.</Notice>}
    {report?.status === "available" && <OverviewReportView report={report} filters={filters} apply={apply} />}
  </div>;
}
