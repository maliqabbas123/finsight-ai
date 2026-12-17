# FinSight AI

**Clarity behind every number.**

FinSight AI is a planned conversational financial intelligence demo for businesses, accounting firms and finance teams. Its flagship workspace, **Ask FinSight**, will answer financial questions by querying verified data and showing where each figure came from. **Financial Overview** will use the same calculations to report performance, customer revenue, budgets and outstanding receivables.

The demo represents **Alder & Finch Consulting Ltd.**, a fictional UK professional services business. Its synthetic GBP records cover January 2025 to December 2026. The fixed reporting date is 31 December 2026. FinSight complements DocFlow AI by focusing on analysis of structured exports.

## Current status

**M3 is complete.** Run 5 passed all six genuine full-agent acceptance scenarios with HTTP 200 on every turn. `POST /api/ask` connects the shared D1 analytics to a bounded GLM-4.7-Flash tool loop through the Workers AI binding. The route defaults off. M4 is ready to build Ask FinSight and Financial Overview against the verified API contracts. [Final acceptance report](experiments/agent-acceptance/results/full-agent-live-v5-original.json), [M4 handoff](docs/05-progress.md#m4-handoff)

**GLM-4.7-Flash** is the approved V1 model. The original Workers AI feasibility run scored **7/8** over **13 inference requests**, taking **28.722 seconds** and about **100.85 neurons**. The only failure was an assertion that rejected a valid multiline answer. A separate offline rescore passed **8/8** using the same evidence and zero additional inference. The trial used a small synthetic fixture. Refer to the [experiment and original evidence](experiments/workers-ai/README.md) and the [progress record](docs/05-progress.md).

## Local setup

Use Node.js 24 and npm 11. The checked-in Wrangler configuration uses a local-only placeholder D1 ID. Local analytics needs no secrets. `.dev.vars.example` shows the default AI-off setting.

```bash
npm ci
npm run db:migrate
npm run db:import
npm run db:verify
npm run dev
```

Wrangler serves the single Worker and its bundled frontend at `http://127.0.0.1:8787`. `/overview` and `/ask` currently use the same minimal shell. `/api/status` returns ready only once D1 has a reconciled snapshot. Run `npm run dev:web` in a second terminal to rebuild static assets on frontend edits. An environment that denies loopback sockets can still run the socket-free D1 integration suite below. [Wrangler local D1](https://developers.cloudflare.com/d1/best-practices/local-development/)

## Dataset and verification

- `npm run data:generate` reproduces [ledger.json](data/demo/ledger.json) and its [manifest](data/demo/manifest.json) from seed `241225`. Pass a directory after `--` to compare regenerated exports without rewriting the tracked files.
- `npm run db:import` validates the source, loads it into the local D1 instance and publishes it only after reconciliation. Re-importing the same snapshot returns `unchanged` after checking the stored rows. An interrupted load can resume against the same manifest. `npm run db:reset -- --confirm` intentionally clears the local demo ledger and reseeds it.
- `npm run check` runs lint, TypeScript checking and 32 unit and fixture tests. `npm run test:d1` runs 70 integration tests against disposable `workerd` D1 databases, including the M1 and M2 regressions and full-dataset assistant tests with a scripted provider. `npm run build` builds the frontend and performs a local Wrangler Worker build with `--dry-run`. All three checks passed during M3 verification.

The snapshot includes 20 customers, 404 invoices, 638 invoice lines and 431 receipts allocated across 432 rows. The 31 December 2026 balance was **£108,832.61** across all five aging buckets. Full control totals and verification results are in [Progress](docs/05-progress.md).

## Shared analytics

The [D1 analytics service](src/worker/analytics/index.ts) covers financial summary, monthly revenue, expense breakdown, comparisons, profit drivers, customer ranking and concentration, outstanding and overdue invoices, aging, budget variance, margin trends, and P&L. The [shared contracts](src/shared/analytics.ts) provide scopes, provenance, availability, formulas, and series and rows for future clients.

`GET /api/overview` defaults to structured calendar year 2026 against the previous year. Use `period=2026`, `period=2026-Q4`, `period=2026-10`, a relative preset such as `period=last-quarter` or `period=last-3-months`, or inclusive `start=2026-10-01&end=2026-10-20`. Optional parameters are `comparison=previous|year-over-year`, `asOf=YYYY-MM-DD` for receivables, and `customerLimit=1..20`. A snapshot that is loading returns HTTP 503. Invalid parameters return HTTP 400. A valid out-of-coverage request returns an explicit unavailable report.

For `GET /api/overview?period=2026-10&comparison=year-over-year`, the KPI portion of the response is:

```json
{
  "revenuePence": 9144720,
  "expensesPence": 6916400,
  "profitPence": 2228320,
  "margin": { "valueBp": 2437, "reason": null }
}
```

Revenue follows invoice issue dates. Expenses follow recognition dates. Receivables use applicable allocations through the reporting date. Reported GBP amounts are integer pence. Ratios use basis points with halves rounded away from zero and return a reason for undefined values. Favorable expense variance is budget less actual. Favorable revenue and profit variance are actual less budget. Budget comparisons require complete calendar months and all relevant budget rows. Profit drivers quantify ledger contributions. See [accounting requirements](docs/01-requirements.md) for the simplified accounting scope.

The socket-free integration suite exercises the real D1 binding and the Worker request handler. The genuine acceptance run used the loopback acceptance Worker. Hosted CPU profiling remains pending.

## Ask FinSight

The [tool registry](src/worker/agent/tools.ts) exposes 13 read-only tools for the twelve analytical domains. Outstanding and overdue invoice lists have separate tools. Periods use the Overview presets or an inclusive `YYYY-MM-DD..YYYY-MM-DD` range. Optional filters take stable customer, service line, or expense category IDs from D1. Customer rankings and invoice lists cap displayed rows at 20 and 50 respectively. The ledger supplies company-wide operating profit and customer or service revenue. It has no costs allocated to individual customers or services.

The binding adapter calls `@cf/zai-org/glm-4.7-flash`, preserves provider call IDs for tool replies, and records latency and reported usage. The model selects tools. The Worker checks recognizable scopes and capabilities, assembles facts and visuals from verified D1 evidence, and returns directly when a tool batch covers the request. Incomplete analysis can require another tool round or model selection. A later provider failure can preserve verified work in a partial response, while a timeout without useful evidence returns a safe error. Tool activity includes the applied arguments, reporting dates, sources and formulas. [Binding adapter](src/worker/agent/provider.ts), [GLM-4.7-Flash](https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/), [Workers AI binding](https://developers.cloudflare.com/workers-ai/configuration/bindings/)

`POST /api/ask` accepts JSON. A follow-up uses the same `threadId`, the visitor cookie, and the latest response's `contextToken`. The HMAC envelope expires within 24 hours and binds up to four verified scope anchors to the visitor, thread and snapshot. Follow-ups re-query D1. An explicit standalone monthly margin breakdown for the target or baseline of a signed comparison resolves that period directly and uses a fresh D1 query without an inference call. Optional `history` contains only prior user strings and is treated as untrusted context. There is no server-side transcript store.

### Example request

```json
{
  "threadId": "annual-review",
  "question": "What was our operating profit in 2026?"
}
```

### Selected response fields from a mocked inference turn against real D1

```json
{
  "status": "answered",
  "summary": "Company operating profit (2026-01-01 to 2026-12-31) · £386,487.20",
  "metrics": [
    { "id": "t1.profit", "toolRunId": "t1", "label": "Company operating profit",
      "value": 38648720, "unit": "pence", "reason": null }
  ],
  "charts": [],
  "tables": []
}
```

The [response contract](src/shared/assistant.ts) also includes findings, executed tools, dataset provenance, suggestions and telemetry. Completed outcomes are `answered`, `partial`, `clarification` and `unsupported`. Errors use stable codes with HTTP status, including invalid input (400), denied access (403), payload limit (413), quota (429), provider failure (502), disabled or unavailable service (503), and timeout (504). App and provider quota codes are distinct.

Per turn, limits are 12 KiB JSON, a 1,000-character question, four history messages within 3 KiB, 20 KiB per inference payload, four provider calls, three tool rounds and four executed tools. Completions are capped at 768 tokens and 4 KiB of final text. Provider calls have a 12-second deadline inside a 30-second turn deadline. Cancellation caps waiting and subsequent work. Upstream inference may still consume usage after a timeout.

### Bounded live acceptance

`npm run agent:acceptance -- --plan` prints the scenarios and budgets offline. The six scenarios cover annual results, year-over-year drivers, contextual monthly follow-ups, concentration with budget variance, overdue invoices with aging, and unsupported customer profitability.

After separate approval for genuine inference, initialize local D1 using the setup above. In the ignored `.dev.vars.acceptance`, set `AI_ENABLED=true` and distinct random `FINSIGHT_ACCEPTANCE_KEY` and `FINSIGHT_CONTEXT_KEY` values of at least 32 characters. Keep the operator key in the runner's shell environment as `FINSIGHT_ACCEPTANCE_KEY`. Start the acceptance Worker with the existing authorized Cloudflare account from a machine that permits loopback.

```bash
npm run build:web
npm exec -- wrangler dev --env acceptance --ip 127.0.0.1
```

In a second terminal run the approved evaluation.

```bash
npm run --silent agent:acceptance -- --live --approve-bounded-inference > /tmp/finsight-agent-acceptance-next.json
```

The runner targets loopback, preserves the cookie and context across related turns, uses no retries, and stops within six turns, 16 provider requests and a 120-second run budget. It records correctness checks against M1/M2 controls, response statuses, table titles, synthesis categories, tool outcomes, latency and reported usage. The acceptance environment uses local D1 and a remote Workers AI binding. Even a local Worker makes metered calls in that environment. [Workers AI local development](https://developers.cloudflare.com/workers-ai/configuration/bindings/)

Runs 2 and 5 completed the same six scenarios against the synthetic dataset. [Run 2 report](experiments/agent-acceptance/results/full-agent-live-v2-original.json), [Run 5 report](experiments/agent-acceptance/results/full-agent-live-v5-original.json)

| Measurement | Run 2 | Run 5 | Observed change |
| --- | ---: | ---: | ---: |
| Scenarios passed | 3/6 | 6/6 | +3 |
| Total runtime | 23.286 s | 7.013 s | 69.9% lower |
| Provider requests | 10 | 4 | 60% fewer |
| Reported neurons | 173.57 | 59.97 | 65.5% lower |

Run 5 averaged **1.17 seconds per turn** and **1.75 seconds per LLM-backed turn**, measured by the loopback runner. Each of the four LLM-backed turns completed after one inference request with zero additional synthesis calls. The signed monthly margin follow-up and the unsupported profitability response each used zero inference calls.

These measurements cover six sequential acceptance scenarios with local D1 and live Workers AI. Hosted latency, throughput, repeatability, and usage under public traffic remain unverified. The first inference request can still time out. The acceptance route requires the operator key and a loopback request even with `AI_ENABLED=true`. Turnstile hostname/action verification, the public visitor cookie, durable D1 quotas and hosted resource checks remain release gates. [M3 closeout](docs/05-progress.md#final-genuine-acceptance-and-m3-closeout)

## Documentation

| File | Purpose |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Implementation guardrails |
| [Requirements](docs/01-requirements.md) | Product scope, analytical domains and accounting rules |
| [UI/UX](docs/02-ui-ux.md) | Workspace behavior, visual system and accessibility |
| [Architecture](docs/03-architecture.md) | Data model, ingestion, API, agent and deployment decisions |
| [Implementation plan](docs/04-implementation-plan.md) | Milestones and acceptance checks |
| [Progress](docs/05-progress.md) | Evidence, risks and prerequisites |
