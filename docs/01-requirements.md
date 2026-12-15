# 01 · Product requirements

## Product and audience

FinSight AI pairs a financial overview with a conversational analyst for small-business owners, finance teams and accounting firms. Its portfolio value is demonstrating the full path from reproducible accounting exports to a relational ledger, reconciled analysis and a grounded answer. It complements DocFlow AI at the downstream analytics stage.

The demo uses **Alder & Finch Consulting Ltd.**, a fictional UK consultancy with about 20 customers, GBP records from January 2025 through December 2026, and the service lines consulting, implementation, retainers and support. Expense categories are payroll, contractors, software, marketing, rent and administration. Label the company, dataset and exported evidence as synthetic. Source files are first-party demo exports.

## V1 workspaces

| Workspace | Required behavior |
| --- | --- |
| Financial Overview | Select a month, quarter, year or custom range. Show revenue, operating expenses, operating profit and margin with an available comparable period. Include monthly performance, expense breakdown, customer ranking, actual versus budget and outstanding receivables. Provide contextual entry points into Ask FinSight that carry the selected period and prompt. |
| Ask FinSight | Accept free-form variations and combinations across supported domains. Offer editable suggestions for new conversations, tool-backed answers, contextual follow-ups and clarification. Show an analytical summary, findings, relevant charts and tables, expandable calculation details and executed tool activity, reporting periods and provenance. Provide local conversation history, new conversation, unsupported-question handling, loading, failure, retry and quota states. |

## Analytical domains

| Domain | Required result |
| --- | --- |
| Financial summary and profitability | Revenue, expenses, operating profit and margin for the period. |
| Monthly revenue trends | Invoiced revenue by calendar month, with partial date-range buckets identified. |
| Expense category analysis | Expense totals and category share for the period. |
| Financial period comparisons | Baseline and target values with money, relative change and margin changes where defined. |
| Profit change and drivers | A reconciled bridge from baseline to target operating profit, attributing changes to service-line revenue and expense categories. |
| Customer revenue ranking | Customers sorted by invoiced revenue descending, with stable tie-breaking and an explicit limit. |
| Customer revenue concentration | Top-customer and top-N shares against all company revenue for the same period. |
| Outstanding and overdue invoices | Open and overdue balances and counts at the reporting date, with bounded open and overdue invoice lists on request. |
| Receivables aging | Open balances and invoice counts by age bucket at one reporting date. |
| Actual versus budget | Actuals, budget and favorable-signed variance for complete calendar months, with total and category detail. |
| Profit margin trends | Monthly operating profit and margin. Calculate each margin from that month's own revenue. |
| Profit and loss statement | Simplified P&L grouped by service line and expense category with reconciled totals. |

## Periods and terminology

- Use calendar dates in the UK business calendar (`Europe/London`). Coverage runs from **1 January 2025** through **31 December 2026** inclusive. The fixed demo reporting date is **31 December 2026**. Display inclusive dates and query flows with a half-open interval `[start, endExclusive)`. Date-only fields avoid timezone shifts.
- Month, calendar quarter, calendar year and explicit inclusive date ranges resolve to the same canonical interval. The initial Overview shows full calendar year 2026 against 2025. Presets use the preceding equivalent calendar unit. A custom range uses the immediately preceding interval with the same number of days. Explicit comparisons may use unequal lengths, with both durations shown and a comparable-period warning. No annualization.
- “Today” and “this month/quarter/year” resolve against the demo reporting date. “Last month/quarter/year” means the preceding calendar unit. “Last N months” means the N completed months before the current calendar month. “Year to date” runs from 1 January through the reporting date. Display the resolved basis in the answer.
- “That period” or “same customer” uses an unambiguous reference from the latest relevant turn or Overview entry. An explicitly stated period overrides context. Ask if the fiscal basis, year, target period or metric cannot be resolved. “Revenue” means invoiced accrual revenue. “Cash received,” “net profit,” and “sales” where cash versus invoices is unclear require clarification or an explanation of available measures. The product does not report cash flow, cash balances or statutory net profit.
- Financial flows use a period. Receivables use a single as-of date, independent of period start. Overview defaults to the selected period's end for receivables and labels it. A standalone “what's overdue?” uses the fixed demo reporting date unless the visitor specifies another date. Tool results report the resolved period or as-of date explicitly.
- Out-of-coverage requests return the available dates and an unavailable result. Do not silently shorten them. Missing or incomplete prior periods suppress the comparison, while available current-period values still display. Custom ranges can show actuals at day precision. Budget comparisons require a complete set of calendar months and budget rows. Offer a whole-month range if necessary.

## Calculation policy

| Measure | Rule |
| --- | --- |
| Money and accrual basis | Use integer GBP pence and validate numeric fields as safe integers, including aggregated outputs. Invoice issue date is the revenue recognition date. Revenue is the sum of line net amounts from issued invoices. Expense recognition uses the explicit expense date. Use positive magnitudes for ordinary expense amounts. Payments affect receivables and leave revenue and operating profit unchanged. |
| Profit and growth | Operating profit = accrual revenue − operating expenses. Margin = operating profit ÷ revenue. Compute ratios from unrounded totals and serialize rounded basis points (one hundredth of a percentage point). Margins compare in percentage points. Period deltas are target − baseline. Relative change uses the delta ÷ positive baseline, and is unavailable for zero, negative or missing baselines. |
| Profit bridge | For each service line use target revenue − baseline revenue. For each expense category use baseline expenses − target expenses. Contributions sum to the operating profit change in pence. Explain measured contributions without inferring causes beyond the ledger. |
| Customer and expense shares | Divide a segment or the sum of the ranked customers by the corresponding unfiltered company total. If the denominator is zero or unavailable, return an unavailable share. Rank by value, then by stable reference ID for ties. |
| Receivables | At the end of the as-of date, include invoices issued by that date. Open balance = invoice line total − allocated payments received on or before that date. An invoice with a positive balance and due date earlier than the as-of date is overdue. A due-today balance is current. Bucket positive balances into current, 1–30, 31–60, 61–90 and 91+ days past due using date-only day differences. |
| Budget variance | Revenue and operating profit favorability = actual − budget. Expense favorability = budget − actual. Budget operating profit = budget revenue − budget expenses. Variance % = favorable-signed variance ÷ positive budget magnitude (positive budget profit for profit variance). Label favorable/unfavorable separately from growth direction. A planned zero remains zero and has no variance percentage. |
| Availability and presentation | Return true zero for an empty but complete covered slice. Return an explicit unavailable value and reason for missing coverage, budget rows or undefined ratios. Never coerce an unavailable calculation to zero. Aggregate invoice line amounts and payment allocations separately at invoice level before joining to avoid duplication. Round for display only. |

The simplified ledger records GBP invoice and expense amounts exclusive of VAT. The synthetic invoice face amount is the sum of its modeled line amounts, with no VAT liability or collection modeled. Tax, financing, depreciation, credit notes, refunds, bad-debt adjustments, prepayments and currency conversion are outside the fixture. The P&L is an operating analysis of the demo ledger.

## V1 boundaries

Exclude live accounting integrations and scheduled synchronization, forecasting, bank connections, transaction writes, arbitrary SQL, document extraction and RAG, vector databases, complex agents, multi-tenancy, sign-in, billing and admin configuration UI. The project may present observed technical results with evidence. Keep screenshots, promotional videos, case studies and marketing publication for the collective portfolio presentation phase.
