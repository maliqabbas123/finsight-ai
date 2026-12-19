# FinSight AI

**Clarity behind every number.**

FinSight AI is a conversational financial intelligence demo for businesses, accounting firms and finance teams. Its flagship workspace, **Ask FinSight**, answers financial questions by querying verified data and showing where each figure came from. **Financial Overview** uses the same calculations to report performance, customer revenue, budgets and outstanding receivables.

The demo represents **Alder & Finch Consulting Ltd.**, a fictional UK professional services business. Its synthetic GBP records cover January 2025 to December 2026. The fixed reporting date is 31 December 2026. FinSight complements DocFlow AI by focusing on analysis of structured exports.

**Live demo** · [Financial Overview](https://finsight-ai.maliq-abbas123.workers.dev/overview) · [Ask FinSight](https://finsight-ai.maliq-abbas123.workers.dev/ask)

## Current status

**M6 is complete.** The live Worker serves both workspaces from the reconciled production D1 snapshot. Public Ask uses GLM-4.7-Flash behind Managed Turnstile and durable quotas. The owner confirmed the hosted browser and global quota checks and three consecutive financial answers on 19 December 2026. Physical mobile and assistive-technology checks remain open. [M6 closeout](docs/05-progress.md#m6-production-closeout)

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

Wrangler serves the Worker and frontend at `http://127.0.0.1:8787`. Open `/overview` for period-based financial reporting or `/ask` for analytical conversations. `/api/status` returns ready once D1 has a reconciled snapshot. Run `npm run dev:web` in a second terminal to rebuild assets on frontend edits. The default development environment leaves AI disabled. The test suite renders Ask responses from real local D1 with an explicitly labeled scripted provider. [Wrangler local D1](https://developers.cloudflare.com/d1/best-practices/local-development/)

## Dataset and verification

- `npm run data:generate` reproduces [ledger.json](data/demo/ledger.json) and its [manifest](data/demo/manifest.json) from seed `241225`. Pass a directory after `--` to compare regenerated exports without rewriting the tracked files.
- `npm run db:import` validates the source, loads it into the local D1 instance and publishes it only after reconciliation. Re-importing the same snapshot returns `unchanged` after checking the stored rows. An interrupted load can resume against the same manifest. `npm run db:reset -- --confirm` intentionally clears the local demo ledger and reseeds it.
- `npm run check` runs lint, TypeScript checking and the unit and fixture tests. `npm run test:d1` runs integration tests against disposable `workerd` D1 databases, including workspace rendering and assistant availability checks against actual Worker responses. `npm run build` builds the frontend and performs a local Wrangler Worker build with `--dry-run`.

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

These measurements cover six sequential acceptance scenarios with local D1 and live Workers AI. Hosted latency, throughput, repeatability, and usage under public traffic remain unverified. The first inference request can still time out. The acceptance route requires the operator key and a loopback request even with `AI_ENABLED=true`. [M3 closeout](docs/05-progress.md#final-genuine-acceptance-and-m3-closeout)

### Public Ask protection

Public Ask uses a managed Turnstile widget and requires a fresh token, a signed browser cookie and a request ID for every submission. The request ID is `<Unix time in milliseconds>.<UUID v4>` and is valid for 24 hours. The browser refreshes the widget after a submission and preserves the draft on failure. A retry after an unknown outcome reuses the same request ID. Explicit resubmission after a known outcome uses a fresh ID and can consume another turn. The local operator key only applies to the loopback acceptance environment. [Turnstile validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)

The default caps are **25 public turns per UTC day globally**, **4 per UTC day per browser** and **2 per UTC minute per browser**. The signed cookie identifies a browser while present. Clearing the cookie or changing browsers can create another visitor allowance, while the global quota still applies. D1 reserves the turn and both replay keys atomically before inference. Invalid or unverified submissions consume no turn. An admitted request counts against the quota after a provider failure or timeout. App quota errors return HTTP 429 and `Retry-After`. Accepted and quota-rejected responses can include the server’s remaining daily allowance and UTC reset time. Provider quota exhaustion has a separate error code. [Admission and retention](docs/03-architecture.md#abuse-controls-and-launch-budget)

## M6 deployment preparation

The current release uses one Worker with static assets at `finsight-ai.maliq-abbas123.workers.dev`, D1 binding `DB`, Workers AI binding `AI` and Turnstile action `ask_finsight`. Production uses `AI_MODE=public`, `AI_ENABLED=true` and `AI_ADMISSION_CHECKS=false`. The checked-in local and acceptance configurations default to AI off. Worker signing secrets and the Turnstile secret stay in Cloudflare secrets. Local production configuration, secret files and Wrangler database state are Git-ignored.

### Hosted acceptance and operating limits

Production D1 applied both migrations and reconciled the two-year synthetic snapshot. The remote ledger CLI uses ordered `--command --json` query batches for reconciliation. The browser loads Turnstile through its explicit readiness callback. Siteverify uses `redirect: "manual"` and rejects every non-2xx response before admission, keeping the secret-bearing POST on the original destination. The owner verified browser Turnstile admission and global quota enforcement. [M6 evidence and fixes](docs/05-progress.md#m6-production-closeout), [Workers redirect handling](https://developers.cloudflare.com/workers/runtime-apis/request/#redirect-handling)

| Hosted scenario | Verified financial result |
| --- | --- |
| 2026 financial summary | Operating profit **£386,487.20** and invoiced revenue **£1,032,418.20**. |
| Contextual year-over-year profit drivers | Operating profit decreased **£185,637.80** versus 2025. All ten driver rows reconciled. Payroll was the largest negative contribution at **−£58,800.00**. |
| Monthly operating margin follow-up | The signed context retained 2026. The chart and 12-row performance table agreed, including **42.11%** in January, **8.67%** in August and **28.34%** in December. |

The owner’s dashboard capture spans multiple deployment versions. It recorded **22 invocations**, **0 runtime exceptions**, **3.78 s request duration P99**, **4 ms median CPU**, **22 ms reported CPU P99**, **74 ms startup P99** and **5.09 MB memory P99**. The Workers AI dashboard showed **14.11 neurons** at capture time. Final usage across the three turns, per-turn latency and exact dispatch counts were unavailable. [Hosted evidence](docs/05-progress.md#hosted-browser-and-inference-evidence)

Workers Free documents **10 ms CPU per HTTP request** and allows some flexibility for infrequent overages. Monitor CPU by deployment version and watch for `exceededCpu` or error 1102. The small mixed-version dashboard sample leaves sustained traffic capacity unverified. Public admission caps remain 25 turns globally per UTC day, four turns per browser per UTC day, and two per browser per UTC minute. [Workers CPU limits](https://developers.cloudflare.com/workers/platform/limits/#cpu-time)

### Recovery and redeployment

For an authorized redeploy, use the procedure below. Start with AI off. For an urgent disable, set `AI_ENABLED=false` and `AI_ADMISSION_CHECKS=false` in `wrangler.production.jsonc` and redeploy, or roll back to the recorded AI-off version using Wrangler or the dashboard. Check that `GET /api/status` reports `askAccess: "ai_disabled"` and Financial Overview still loads. A Worker rollback leaves D1 data and migrations in place. [Workers rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)

1. Confirm the existing Cloudflare account, its plan and current shared usage. Choose the exact public HTTPS hostname and create or select the production D1 database and a **Managed** Turnstile widget restricted to that hostname. Save the production D1 name and ID and the widget keys. Workers AI currently documents a shared free allowance of 10,000 neurons per day. Treat 25 admitted turns and up to four dispatches each as an attempt ceiling, then verify actual CPU, D1 and neuron use on the existing account. [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
2. Copy `wrangler.jsonc` to the ignored `wrangler.production.jsonc` in the repo root. Remove the `env.acceptance` block from the copy. Keep the main file and static asset routing. Set the `DB` binding to the actual remote D1 name and ID, keep `migrations_dir: "migrations"`, and remove `remote: false`. Add the top-level Workers AI binding with `"ai": { "binding": "AI" }`. Set `workers_dev` to `true` if using the Worker’s `workers.dev` hostname. For an owned custom domain, set `workers_dev` to `false` and add a `routes` entry with `pattern` set to the exact hostname and `custom_domain` set to `true`. Use that same hostname for the Turnstile allowlist and `TURNSTILE_HOSTNAME`.

   | Wrangler variable | Initial production value |
   | --- | --- |
   | `AI_MODE` | `public` |
   | `AI_ENABLED` | `false` |
   | `AI_ADMISSION_CHECKS` | `false` |
   | `TURNSTILE_SITE_KEY` | Actual public sitekey from the Managed widget |
   | `TURNSTILE_HOSTNAME` | Exact lowercase public hostname without scheme or path |
   | `TURNSTILE_ACTION` | `ask_finsight` |
   | `AI_GLOBAL_DAILY_LIMIT` | `25` |
   | `AI_VISITOR_DAILY_LIMIT` | `4` |
   | `AI_VISITOR_MINUTE_LIMIT` | `2` |

   Provide `TURNSTILE_SECRET_KEY`, `FINSIGHT_VISITOR_KEY` and `FINSIGHT_CONTEXT_KEY` as Worker secrets. Generate distinct random visitor and context keys with at least 32 characters, for example with `openssl rand -hex 32` run separately for each. Keep these values in an ignored `.env.production` for the first deploy or supply them through the Worker’s secret settings. The public sitekey is the only widget key the browser receives. Omit the acceptance operator key from the production configuration. [Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

3. Apply both migrations, import the published synthetic dataset and verify its reconciliation before serving traffic. Use the checked output from `db:verify` and the snapshot shown by `/api/status`. The remote importer requires the explicit Wrangler config and runs ordered query batches of up to 10 statements and 24,000 SQL bytes via `wrangler d1 execute --remote --command --json`. D1 returns the rows used for reconciliation and publication. Local development still uses Wrangler’s local SQL file path. [Wrangler D1 execution](https://developers.cloudflare.com/d1/cli-commands/#d1-execute), [D1 batch query API](https://developers.cloudflare.com/api/d1/methods/query/)

   ```bash
   npm exec -- wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc
   npm run db:import -- --remote --config wrangler.production.jsonc
   npm run db:verify -- --remote --config wrangler.production.jsonc
   npm run build:web
   npm exec -- wrangler deploy --dry-run --config wrangler.production.jsonc
   npm exec -- wrangler deploy --config wrangler.production.jsonc --secrets-file .env.production
   ```

   If both migrations have already succeeded, rerun only `db:import` and `db:verify` from the block above. Use the same approved snapshot. Import resumes a matching snapshot in `loading` state and verifies an already-ready matching snapshot without writes. A conflicting snapshot or stored row stops the import for investigation.

4. Confirm Overview and Ask history work with AI off. For hosted security checks, temporarily set `AI_ADMISSION_CHECKS=true` while leaving `AI_ENABLED=false`, then deploy the updated config. The widget and public admission use the real production settings, and an admitted request returns `verification_only` with zero provider dispatches. Verify the actual cookie flags, hostname/action, fresh-token and request-ID handling, 429 scopes and UTC reset timing. Temporarily lower the limits to exercise exhaustion with a few turns, then restore the intended limits. Verification-only turns consume the same quota. Allow for them in the smoke budget or wait for UTC rollover. Verify keyboard and screen-reader behavior, composer positioning with the mobile keyboard open, independent table scrolling, chart interactions and access to calculation details. [M6 acceptance criteria](docs/04-implementation-plan.md#hosted-acceptance-budget)
5. After those checks and explicit inference approval, set `AI_ADMISSION_CHECKS=false` and `AI_ENABLED=true` and deploy the updated config. Any authorized hosted smoke uses the public browser, valid Turnstile challenges and normal quotas. Record sanitized statuses, results, provider dispatches and reported usage. Review Worker CPU and error rates, D1 query usage and account-wide Workers AI neuron consumption in Cloudflare.

## Documentation

| File | Purpose |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Implementation guardrails |
| [Requirements](docs/01-requirements.md) | Product scope, analytical domains and accounting rules |
| [UI/UX](docs/02-ui-ux.md) | Workspace behavior, visual system and accessibility |
| [Architecture](docs/03-architecture.md) | Data model, ingestion, API, agent and deployment decisions |
| [Implementation plan](docs/04-implementation-plan.md) | Milestones and acceptance checks |
| [Progress](docs/05-progress.md) | Evidence, risks and prerequisites |
