import { BookOpen, GitCompareArrows } from "lucide-react";
import type { AskAnswer, AssistantChart, AssistantScope, AssistantTable } from "../shared/assistant";
import { dateLabel, financialText, rangeLabel, reportDate, reportMonth, valueLabel } from "./finance";
import { Disclosure, FinancialChart, ValueTable } from "./ui";

function scopeText(scope: AssistantScope) {
  return [
    scope.period && (scope.baseline ? "Target " : "") + rangeLabel(scope.period.start, scope.period.end),
    scope.baseline && "Baseline " + rangeLabel(scope.baseline.start, scope.baseline.end),
    scope.asOf && "As of " + dateLabel(scope.asOf),
  ].filter(Boolean).join(" · ");
}

function ResultChart({ chart }: { chart: AssistantChart }) {
  const labels = chart.categories.map(reportDate);
  return <section className="answer-figure">
    <h4>{chart.title}</h4>
    <FinancialChart title={chart.title} labels={labels} unit={chart.unit}
      series={chart.series.map((series) => ({ ...series, kind: chart.kind }))} />
    <Disclosure label="View chart values" icon>
      <ValueTable label={chart.title + " values"} columns={[{ label: "Period or category", period: chart.categories.every((label) => /^\d{4}-\d{2}(?:$|-)/.test(label)) }, ...chart.series.map((series) => ({ label: series.label, numeric: true }))]}
        rows={chart.categories.map((category, index) => [reportMonth(category), ...chart.series.map((series) => valueLabel(series.values[index] ?? null, chart.unit))])} />
    </Disclosure>
  </section>;
}

function ResultTable({ table }: { table: AssistantTable }) {
  return <section className="answer-figure">
    <h4>{table.title}</h4>
    <ValueTable label={table.title} columns={table.columns.map((column) => ({
      label: column.label, numeric: column.unit !== "text", period: column.label === "Period",
    }))}
      rows={table.rows.map((row) => row.map((cell, index) => {
        const unit = table.columns[index].unit;
        return typeof cell === "number" && unit !== "text" ? valueLabel(cell, unit) : typeof cell === "string" ? reportMonth(cell) : cell ?? "Unavailable";
      }))} />
  </section>;
}

const outcomeLabels = { answered: "Analysis", partial: "Partial analysis", clarification: "Clarification needed", unsupported: "Outside ledger scope" };
const partialNotes = {
  unavailable_data: "Some figures are unavailable for the requested reporting scope.",
  invalid_synthesis: "Only part of your request could be verified from the ledger.",
  turn_limit: "The analysis reached its processing limit. The report shows the results verified so far.",
  unsupported_capability: "Part of your request is outside the available ledger data.",
  provider_interrupted: "The provider stopped before the analysis was complete. The results below are verified.",
};

function profitContributions(table: AssistantTable) {
  const change = table.columns.findIndex(({ label, unit }) => label === "Contribution to profit change" && unit === "pence");
  const contributions = table.rows.flatMap((row) => {
    const label = row[0];
    const value = row[change];
    return typeof label === "string" && typeof value === "number" && value !== 0 ? [{ label, value }] : [];
  }).sort((left, right) => Math.abs(right.value) - Math.abs(left.value));
  const negative = contributions.find(({ value }) => value < 0);
  const positive = contributions.find(({ value }) => value > 0);
  return [
    negative && `Largest negative contribution · ${negative.label} reduced operating profit by ${valueLabel(-negative.value, "pence")}.`,
    positive && `Largest positive contribution · ${positive.label} added ${valueLabel(positive.value, "pence")} to operating profit.`,
  ].filter((finding): finding is string => !!finding);
}

function reportPresentation(answer: AskAnswer) {
  const { metrics, charts, tables, tools, status, summary, findings } = answer;
  if (status === "clarification" || status === "unsupported") return { headline: financialText(summary), metrics, insights: [] };
  const monthly = new Set([...tables, ...charts].filter(({ id }) => /\.(?:performance|margin-trend)$/.test(id)).map(({ toolRunId }) => toolRunId));
  const displayed = metrics.filter(({ id, toolRunId }) => !monthly.has(toolRunId) || !/\.margin-\d+$/.test(id));
  const bridge = tables.find(({ id }) => id.endsWith(".bridge"));
  const change = metrics.find(({ id, toolRunId, unit }) => id.endsWith(".profit-change") && unit === "pence" &&
    (toolRunId === bridge?.toolRunId || tools.every(({ name }) => name === "compare_financial_periods" || name === "analyze_profit_drivers")));
  const lead = change?.value != null && new Set(metrics.map(({ toolRunId }) => toolRunId)).size === 1 ? change : undefined;
  let headline: string;
  if (lead && lead.value !== null) {
    headline = lead.value === 0 ? "Operating profit held steady" :
      `Operating profit ${lead.value < 0 ? "fell" : "rose"} by ${valueLabel(Math.abs(lead.value), "pence")}`;
  } else if (monthly.size && !displayed.length) headline = "Monthly operating margins";
  else if (displayed.length === 1) headline = financialText(displayed[0].label.replace(/^Company /, ""));
  else if (displayed.length === 2 && displayed.some(({ id }) => id.endsWith(".profit")) && displayed.some(({ id }) => id.endsWith(".revenue"))) {
    headline = "Operating profit and invoiced revenue";
  } else headline = "Financial analysis";

  const startingFinding = findings.find(({ text }) => summary.startsWith(text));
  const detail = startingFinding ? summary.slice(startingFinding.text.length).trim() : !metrics.length ? summary : "";
  const note = status === "partial" ? financialText(detail || partialNotes[answer.reason]) : undefined;
  return { headline, note, metrics: displayed.filter(({ id }) => id !== lead?.id), insights: bridge ? profitContributions(bridge) : [] };
}

export function AnswerReport({ answer, mock }: { answer: AskAnswer; mock: boolean }) {
  const scopes = [...new Set(answer.tools.map(({ scope }) => scopeText(scope)).filter(Boolean))];
  const { headline, note, metrics, insights } = reportPresentation(answer);
  return <article className="answer-report" aria-label={outcomeLabels[answer.status]}>
    <div className="answer-byline"><span className="mini-brand" aria-hidden><BookOpen size={14} /></span><strong>FinSight</strong>
      <span className={answer.status === "partial" ? "status-partial" : "muted"}>{outcomeLabels[answer.status]}</span>
      {mock && <span className="preview-note">Scripted preview</span>}
    </div>
    <h3>{headline}</h3>
    {!!scopes.length && <ul className="answer-scopes" aria-label="Reporting scope">
      {scopes.map((scope) => <li key={scope}><GitCompareArrows size={14} aria-hidden />{scope}</li>)}
    </ul>}
    {note && <p className="partial-note">{note}</p>}
    {!!metrics.length && <dl className="answer-metrics">
      {metrics.map((metric) => <div key={metric.id}><dt>{financialText(metric.label)}</dt><dd>{valueLabel(metric.value, metric.unit)}</dd>
        {metric.reason && <small>{metric.reason.replaceAll("_", " ")}</small>}</div>)}
    </dl>}
    {!!insights.length && <section className="findings"><h4>Key findings</h4><ul>
      {insights.map((finding) => <li key={finding}>{finding}</li>)}
    </ul></section>}
    {answer.charts.map((chart) => <ResultChart key={chart.id} chart={chart} />)}
    {answer.tables.map((table) => <ResultTable key={table.id} table={table} />)}
    <Disclosure label={answer.tools.length ? "Calculation details and provenance" : "Data provenance"}>
      <p className="provenance-summary">{answer.dataset.company} · Synthetic GBP ledger · Version {answer.dataset.version}</p>
      <p className="muted">Coverage {rangeLabel(answer.dataset.coverageStart, answer.dataset.coverageEnd)}</p>
      <div className="tool-list">{answer.tools.map((tool) => <section key={tool.id} className="tool-detail">
        <div className="tool-heading"><code>{tool.name}</code><span>{tool.status} · {tool.elapsedMs} ms</span></div>
        {scopeText(tool.scope) && <p>{scopeText(tool.scope)}</p>}
        {Object.keys(tool.args).length > 0 && <dl className="tool-args">
          {Object.entries(tool.args).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
        </dl>}
        {tool.note && <p>{tool.note.replaceAll("_", " ")}</p>}
        {!!tool.calculations.length && <ul>{tool.calculations.map((item) => <li key={item}>{item}</li>)}</ul>}
        {!!tool.sources.length && <p className="muted">Sources · {tool.sources.map((source) => source.replaceAll("_", " ")).join(" · ")}</p>}
        {!!tool.limitations.length && <p className="muted">{tool.limitations.join(" ")}</p>}
      </section>)}</div>
    </Disclosure>
  </article>;
}
