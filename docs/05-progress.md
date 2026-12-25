# 05 · Progress and release prerequisites

**M6 is complete.** The live portfolio demo runs on production D1 with Turnstile-protected Ask FinSight. The hosted browser, global quota check and all three hosted financial scenarios passed. Physical mobile and accessibility checks remain open. [Live demo](https://finsight-ai.maliq-abbas123.workers.dev/), [M6 closeout](#m6-production-closeout)

## Verified evidence

| Evidence | Recorded result |
| --- | --- |
| Genuine Workers AI feasibility experiment | GLM-4.7-Flash scored **7/8** on the original run. **13 genuine calls**, **28.722 seconds**, approximately **100.85 neurons**, no recorded provider errors. |
| Offline rescore | **8/8** with no additional provider requests. The original follow-up chose the right tool, used the correct January period and returned Alder Labs at $6,200. The old assertion could not match the newline between the two labeled lines. |
| Prior local experiment verification | **8/8** mocked scenarios, **7/7** safeguard tests and **3/3** scoring regression tests passed. |
| Specification | Reviewed official technical documentation and calculated the proposed palette's contrast. |
| M1 local verification | Lint and strict TypeScript checking passed. All nine fixture tests and three integration tests passed. The Vite production build and Wrangler Worker dry-run build passed. |
| M2 local verification | Lint and strict TypeScript checking passed. All 17 unit and fixture tests and 15 real local D1 integration tests passed, including the M1 regression suites. The Vite production build and Wrangler Worker dry-run build passed. |
| M3 local verification | Lint and strict TypeScript checking passed. All 24 unit and fixture tests and 25 local D1 integration tests passed. The integration suite uses a scripted Workers AI binding for M3. The Vite production build and Wrangler Worker dry-run build passed. |
| First genuine full-agent run | **1 of 6 passed**, 3 attempted, 5 provider requests, **9.335 seconds**, approximately **82.56 neurons**. Dataset readiness was confirmed. |
| M3 synthesis regression verification | All 24 unit and fixture tests and 33 local D1 integration tests passed, including eight new regression cases with mocked inference. Lint, strict TypeScript, Vite production build and both Wrangler dry-run configurations passed. |
| Second genuine full-agent run | **3 of 6 passed**, all 6 completed with HTTP 200. **10 provider requests**, **23.286 seconds**, approximately **173.57 neurons**. |
| M3 scope and capability regression verification | 31 unit and fixture tests and 60 local D1 integration tests passed, including 7 new period tests and 27 new D1 cases using mocked inference. Lint, strict TypeScript, Vite production build, both Wrangler dry-run builds and the offline acceptance plan passed. |
| Third genuine full-agent run | **0 of 6 passed**, one attempted. The first provider request timed out before tool execution. **12.071 seconds**, usage unavailable. |
| Fourth genuine full-agent run | **4 of 6 passed**, five attempted. **8 provider requests**, **27.345 seconds**, **140.53 reported neurons** plus any unreported consumption from the timed-out request. |
| M3 early completion verification | 32 unit and fixture tests and 70 local D1 integration tests passed, including one new provider-timer case and ten new D1 cases. Lint, strict TypeScript, Vite production build, both Wrangler dry-run builds and the offline acceptance plan passed. |
| Final genuine full-agent run | **6 of 6 passed**, all six completed with HTTP 200. **4 provider requests**, **7.013 seconds**, **59.97 reported neurons**, zero additional synthesis calls. |
| M4 owner browser review | After the corrections, the owner confirmed the annual summary, contextual profit drivers, complete monthly margin chart and table, reporting scope, and sidebar layout from screenshots of the authenticated local browser. |
| M5 public security | 49 public security and quota cases passed against local workerd D1, with mocked Siteverify and Workers AI. This included simultaneous quota reservations and replay attempts on one database. |
| M6 hosted release | Production D1 reconciled, hosted browser and global quota checks passed, and all three financial turns matched the synthetic ledger. |

Keep the [original live report](../experiments/workers-ai/results/glm-live-original.json) and [separate offline rescore](../experiments/workers-ai/results/glm-offline-rescore.json) unchanged. The [experiment README](../experiments/workers-ai/README.md) documents its sample, measurements and reproduction. The results support approval of GLM-4.7-Flash for V1 and demonstrate tool selection, argument generation, multi-tool use, context, numeric grounding, clarification and rejection of the tested injection. They leave repeatability, application performance, real accounting data and broader attack resistance unverified.

## Dependency security validation, 24 December 2026

- Local `main` started clean and matched GitHub at `419abcf`. Both Dependabot PRs were open and mergeable. PR #2 updates ESLint's `cross-spawn` from `7.0.6` to `7.1.2`. PR #1 updates `typescript-eslint`'s nested `minimatch` from `11.0.9` to `11.0.22`, `@isaacs/nonrecursive-glob-match` to `1.1.10`, and nested `brace-expansion` to `5.1.6`. The original lockfile patches apply in that order without a conflict. [PR #2](https://github.com/maliqabbas123/finsight-ai/pull/2) and [PR #1](https://github.com/maliqabbas123/finsight-ai/pull/1).
- On Linux x86-64 with Node.js `24.22.2` and npm `11.19.1`, both candidates passed `npm ci`, `npm run check` (57 tests), and `npm run build` (Vite and a Wrangler dry run). Main's npm audit matched all four Dependabot advisories. PR #2 left only the low-severity `minimatch` advisory. The combined candidate reported zero vulnerabilities. Windows behavior remains untested.
- After a standard install, `npm run test:d1` failed on pre-remediation `main` and both candidates because the test harness passed the native `workerd` binary to Node. Installing with `npm ci --ignore-scripts` preserves the JavaScript launcher used by the existing harness. PR #2 and the combined candidate each passed all 130 local D1 tests using that install. [Workerd test harness maintenance issue #3](https://github.com/maliqabbas123/finsight-ai/issues/3).
- On 25 December 2026, PR #2 merged as `1f3c5d8`, followed by PR #1 as `39b77e2`. The merged lockfile matched the validated candidate. A fresh `npm ci` confirmed the installed versions, `npm audit` reported zero vulnerabilities, and GitHub marked Dependabot alerts #1–#4 fixed.

## Implementation status

| Milestone | Status | Next deliverable or dependency |
| --- | --- | --- |
| M1 · Foundation and ingestion | Complete | One-package scaffold, pinned lockfile, deterministic export, migration and reconciled local D1 import |
| M2 · Shared analytics | Complete | All twelve domains, typed Overview API and deterministic local D1 reconciliation |
| M3 · Agent and API | Complete | Run 5 passed all original live acceptance assertions. |
| M4 · Workspaces | Complete | Owner-approved designs and corrected live browser results recorded below. |
| M5 · Integration and review | Complete | Local security and concurrency results plus the hosted checks recorded in M6. |
| M6 · Hosted release | Complete | Monitor CPU and usage. Physical mobile and assistive-technology checks remain open. |

## Decisions and follow-through

| Item | Decision or open dependency |
| --- | --- |
| Hosting | One Worker with static assets and D1 on `finsight-ai.maliq-abbas123.workers.dev`. Monitor the existing account’s shared allowances. |
| Provider interface | M3 and production use the Workers AI binding. The saved REST feasibility result predates this adapter. The checked-in acceptance environment defines the remote binding for authorized local smoke tests. |
| Accounting assumptions | Fixed reporting date is 31 December 2026. V1 models accrual flows and received-payment allocations on synthetic GBP data. The M1 generator and release manifest define the seeded narratives and control totals. |
| Partial periods and budget | Custom ranges work for actuals. A monthly budget alone cannot establish a valid partial-month target. Present budget as unavailable and offer the whole-month range. |
| Quotas | Production caps are 25 turns per UTC day globally, four per UTC day per browser and two per UTC minute per browser. Monitor shared neuron consumption and retain the AI-off path. |
| Deploy and recovery | Production uses D1 and a Managed Turnstile widget on the configured hostname. Disable inference with both AI flags set to `false` or by rolling back to the AI-off Worker version. [Operations runbook](../README.md#recovery-and-redeployment) |
| Repository state | M2 is committed locally as `b748069` on `main`. M3 staging failed at `.git/index.lock` because Git metadata is read-only in this workspace. |

## M1 ledger and reconciliation

The [source export](../data/demo/ledger.json) was reproduced byte-for-byte from seed `241225`. The [manifest](../data/demo/manifest.json) records the coverage dates, normalized source digest, row counts, and monthly and annual controls in pence. The source declares invoice face amounts for validation. D1 derives those amounts from the normalized line items.

| Entity | Rows |
| --- | ---: |
| Customers | 20 |
| Service lines / expense categories | 4 / 6 |
| Invoices / invoice lines | 404 / 638 |
| Payments / payment allocations | 431 / 432 |
| Expenses | 157 |
| Monthly revenue / expense budgets | 96 / 144 |
| Dataset manifest in D1 | 1 |

| Reconciled GBP measure | 2025 | 2026 | Two years |
| --- | ---: | ---: | ---: |
| Accrual revenue | £1,092,460.00 | £1,032,418.20 | £2,124,878.20 |
| Operating expenses | £520,335.00 | £645,931.00 | £1,166,266.00 |
| Operating profit | £572,125.00 | £386,487.20 | £958,612.20 |
| Receipts and allocated payments, each | £1,014,414.99 | £1,001,630.60 | £2,016,045.59 |

Receivables at 31 December 2026 were **£108,832.61**, of which **£48,949.34** was overdue. The 21 open invoices include six partial balances, with data in all five aging buckets. One receipt settles two invoices. Merewick Bioanalytics accounts for 30.15% of total invoiced revenue and its reduced scope contributes to 2026 revenue weakness. The summer trough, autumn delivery recovery work, increased payroll and software costs, and October showcase give identifiable month and quarter variances. The 2026 expense budget was exceeded by £77,451.00.

## M1 verification environment

- Ran `npm run check`, `npm run test:d1` and the [local production build](../README.md#dataset-and-verification) on Node.js 24.22.2. A clean install from the lockfile also passed using cached packages with lifecycle scripts disabled in this sandbox.
- The local D1 tests exercised the checked-in migration and actual importer through Cloudflare `workerd`'s bundled D1 service. The first import reconciled row-by-row with the manifest and SQL controls. A second import issued only reads and preserved all rows. A simulated interruption after committing a subset of records left the snapshot loading. The same release resumed successfully, while a conflicting stored row blocked publication. The tests also verified native foreign key, uniqueness, date and integer checks.
- This sandbox rejects loopback listeners, so the standard socket-based Wrangler local migration command and HTTP dev server could not run here. The socket-free workerd test exercises the same SQL and loader against real persisted D1 state. The ordinary Wrangler setup commands are in the README for an environment that permits loopback.
- M1 adds a dataset readiness endpoint and the skeletal SPA. The approved deployment architecture otherwise stands. The original experiment reports retained their hashes. No hosted resources or application inference were used for M1.

## Material risks and blockers

- **Free-tier headroom is shared.** The app caps admitted turns and attempts, while actual neuron use depends on payload and response. Check the existing account's plan and DocFlow AI or other workloads. Keep AI off until the zero-additional-cost launch gate is satisfied. Availability remains limited during quota exhaustion.
- **Free Worker CPU is tight.** The M2 local results include query plans, but hosted CPU is unmeasured. Profile large legal responses on the hosted Worker with limits in force. Reduce payloads and query work if needed before seeking any plan change.
- **The public AI route stays abuse-sensitive.** Browser cookies are not proof of identity and the tested injection is narrow. Require Turnstile and atomic global plus visitor quotas before public inference. Keep tool permissions and financial claims constrained even if the model follows a malicious instruction.
- **Hosted evidence is pending.** The saved feasibility trial used tiny USD fixtures and three tools. The GBP agent has mocked inference and real local D1 verification. Genuine full-agent behavior, UI accessibility and public deployment still require verification. The release gates in the [implementation plan](04-implementation-plan.md) are prospective.

## M2 analytics and D1 cross-check

The twelve domains are available through the same TypeScript service. Overview reuses the selected period's grouped P&L for KPIs, monthly performance, category shares and the actual side of budget variance. Date-range SQL aggregates only the necessary groups. D1 query plans confirmed invoice and expense date indexes, the allocation invoice index, and budget month-key lookups. Ranking and invoice detail limits apply to displayed rows. Company revenue and receivable totals use the full applicable scope.

| Actual D1 result | Value |
| --- | ---: |
| Invoiced revenue, 2025–2026 | £2,124,878.20 |
| Receipts, 2025–2026 | £2,016,045.59 |
| Operating profit, 2025 / 2026 | £572,125.00 / £386,487.20 |
| Outstanding / overdue at 31 December 2026 | £108,832.61 / £48,949.34 |
| October 2026 revenue / operating profit | £91,447.20 / £22,283.20 |
| 2026 operating profit movement against 2025 | −£185,637.80 |
| 2026 expense variance on a favorable-signed basis | −£77,451.00 |
| Largest customer share, both years | 30.15% |

The D1 integration suite also uses an independently specified small ledger to verify signed comparisons, split receipts, historical cutoffs, every aging boundary, partial and missing budgets, reconciled drivers, and undefined ratios. Overview responses matched the direct service calls. `npm run check`, `npm run test:d1`, and `npm run build` passed. See the [README](../README.md#shared-analytics) for the HTTP contract and an example.

Receivables use the demo's invoice and allocation model and exclude accounting adjustments listed in the [calculation policy](01-requirements.md#calculation-policy). Service and customer filters support focused revenue analysis. Operating profit uses company expenses because the ledger has no customer or service cost allocation. The integration suite uses the Worker handler and real socket-free D1. Interactive Wrangler and hosted performance remain unverified.

## M3 agent verification and remaining gates

- **Architecture.** `POST /api/ask` validates bounded JSON and runs a maximum of four provider calls, three tool rounds and four tool executions inside a 30-second deadline. Individual inference calls are bounded to 12 seconds and 768 completion tokens. All 13 allowlisted tools reuse the M2 analytics layer. Full-batch validation precedes financial queries.
- **Grounding.** The Worker matches eligible tool evidence to recognizable analytical requirements and resolves intervals, cutoffs and dimensions separately. It assembles requested visuals across the registered domains and returns as soon as a validated tool batch covers all independently confirmed requirements. Incomplete or ambiguous questions may need another tool round or model selection. After a provider interruption, useful tool evidence can still support a scoped answer or a partial report inside the turn deadline. Dates, filters, sources, formulas and unavailable figures are visible. Profit drivers report contributions. Requests for profitability by customer or service line identify the cost-allocation gap. Mixed requests return verified supported analysis with an explicit limitation.
- **Context.** A server-signed envelope binds a bounded set of verified scopes to the visitor, thread and dataset version. Tokens expire within 24 hours. An explicit standalone monthly margin request for either side of a prior comparison resolves against signed target and baseline dates and executes a fresh D1 analytics query directly. Without a verified comparison, that request returns a period clarification. Other follow-ups use the scoped model prompt and perform fresh financial queries. Tests reject tampered, expired, cross-thread and cross-visitor envelopes, as well as client tool results.
- **Measured locally.** With mocked inference and actual D1, the annual answer returned **£386,487.20 operating profit for 2026**. The follow-up comparison returned **−£185,637.80**. Compound and sequential tool execution, invoice aging, rankings, missing budgets, response grounding and API gating were exercised. M1 and M2 tests stayed green.
- **Public security.** M3 is disabled by default and the acceptance route requires loopback and the operator key. The Turnstile and durable quota hook is tested with a simulated rejection. Public Siteverify, a Secure visitor cookie, atomic D1 quotas, hosted performance and cost verification remain release gates. The M4 UI can use the typed contract and mocked turns.

### First genuine full-agent acceptance and local follow-up

The original report was reviewed for credentials and sensitive payloads and preserved byte-for-byte. Its SHA-256 is `a857268e380b801e1396e5b07470226677f554d54b863e2fa93fdfe2a1a59a27`. [Original full-agent acceptance report](../experiments/agent-acceptance/results/full-agent-live-original.json)

| Turn | Original result |
| --- | --- |
| Annual summary | Passed all checks. Two provider calls, 3.215 seconds. |
| Contextual profit drivers | Scope and financial checks passed, including 2026 versus 2025 and **−£185,637.80** operating profit change. Status and required table checks failed. Two provider calls, 3.118 seconds. |
| Monthly operating margin | HTTP **502 `invalid_synthesis`** after one provider call and 3.001 seconds. The runner stopped. |
| Concentration with budget variance, overdue invoices with aging, unsupported profitability | Unattempted. |

The profit-driver figures match the old synthesis fallback exactly. That branch returned `partial` and discarded all chart and table references, accounting for both failed checks. The adapter had successfully executed both comparison tools. The saved diagnostic data does not identify which synthesis validation failed. A separate confirmed gap was that even a valid selection could omit an explicitly requested visual by leaving its ID out.

The monthly turn had no executed financial tool. In the original code, one provider request followed by `invalid_synthesis` is consistent with a parsed final response whose contents failed report assembly. The saved report cannot distinguish invalid JSON, an invalid selection shape or unsupported references, or establish why the model finalized before selecting a tool. The second turn recorded the correct target and baseline separately. There is no evidence that they were swapped on the third turn. The fixed path queries the signed role directly for the supported standalone request, removing dependence on a tool selection for that case.

The regression cases replayed the relevant conditions with mocked provider outputs and the original local D1 dataset. They verified the reconciled driver table, exact January and December 2026 monthly rows, explicit 2025 baseline resolution, safe clarification for forged context, a partial response when driver evidence is absent or from the wrong scope, and sanitized failure categories for premature tool-free finals. The runner now records endpoint status, result status, returned table titles, synthesis categories and actual tool outcomes. Its financial acceptance checks retain the original requirements.

`npm run check`, `npm run test:d1`, `npm run build`, the acceptance-environment Worker dry run and `npm run agent:acceptance -- --plan` passed. All eight original mocked feasibility scenarios, seven safeguards and three scorer regressions also passed. The saved feasibility reports and the ledger retain their original hashes.

### Second genuine full-agent acceptance and local follow-up

The original second report was reviewed for credentials and sensitive payloads and preserved byte-for-byte. Its SHA-256 is `faadcdad167bdd0a677dc504a7df64e59e92a5886e4f190bb1b68890ea8dd7c5`. All six turns returned HTTP 200. [Original second full-agent acceptance report](../experiments/agent-acceptance/results/full-agent-live-v2-original.json)

| Scenario | Original result |
| --- | --- |
| Annual financial summary | Passed. |
| Contextual profit drivers | Passed. The deterministic driver report was complete despite an `invalid_plan` diagnostic. |
| Monthly operating margin follow-up | Passed. Used the signed comparison target and zero inference calls. |
| Customer concentration and expense budget variance | Concentration used calendar 2026 and returned **2,725 basis points**. The requested January 2025 through December 2026 range yields **3,015 basis points**. Expense budget variance was correct at **−7,745,100 pence**. The old endpoint marked the combined report answered. |
| Overdue invoices and receivables aging | Both tools ran at the correct cutoff. The overdue balance was **4,894,934 pence**. `invalid_plan` triggered a partial response that omitted both required tables. |
| Customer profitability | The request triggered customer revenue and company profitability tools. `invalid_plan` triggered partial reporting of unrelated figures. |

The concentration call passed argument validation because 2026 is a valid period; the old assembly had no independent scope requirement for that concentration clause. The receivables fallback retained figures and dropped all visuals because deterministic recovery covered only profit drivers and monthly margin. The named-customer capability guard missed the phrase “how profitable”. All three `invalid_plan` diagnostics mean parsed JSON failed the response schema. The preserved report contains no model response content, so the rejected fields and reasons the model chose its tools remain unknown.

The Worker now checks identifiable analytical clauses independently. It corrects a uniquely resolved date or ranking argument on an already valid read-only tool call and excludes mismatched evidence from assembly and signed context. Missing clauses stay partial. The application attaches scope-matched charts and tables from executed results, with nullable values preserved, and prefers a status-only model completion. A scoped profitability request returns `unsupported` before inference when it stands alone. Mixed requests show the supported portion and explain the cost-allocation gap. The runner reports sanitized schema categories, unknown references, scope mismatches and corrections, missing evidence, and capability failures. The original acceptance assertions and budgets are intact.

Mocked replays with real D1 passed the three original failures. Additional cases exercised alternative date phrasing, duplicate requests for the same tool across distinct periods, absent receivables evidence, customer and service profitability paraphrases, mixed questions, and deterministic chart and table assembly across all approved domains. The original eight mocked feasibility scenarios, seven safeguards and three scorer regressions passed again. The synthetic ledger and original feasibility evidence retain their hashes.

The language checks cover recognizable scopes and capabilities. Broader paraphrase coverage and reliability still require further verification.

### Third and fourth genuine full-agent runs

Both reports were reviewed for credentials and sensitive payloads and preserved byte-for-byte. Run 3 SHA-256 is `c1d58ef62cb3e66c55048d8feea360a2267128a1b6fcb1c30fa12495bbac44bb`. Run 4 SHA-256 is `e32764d13e6138e05cda135c0849e2ca7b9b23519e5d2342daf6dccea98a1798`. [Original third report](../experiments/agent-acceptance/results/full-agent-live-v3-original.json), [Original fourth report](../experiments/agent-acceptance/results/full-agent-live-v4-original.json)

- **Run 3.** The first annual-summary provider request exceeded the 12-second deadline before any tool ran. The endpoint returned HTTP 504 and the runner stopped after **12.071 seconds** and one dispatched request. No provider usage was reported.
- **Run 4.** Annual summary, contextual profit drivers, the signed monthly follow-up and compound concentration with budget variance passed. All three LLM-backed successes recorded `invalid_json` on the second inference request and used deterministic report assembly. The monthly follow-up used zero inference calls. For overdue invoices and aging, both tools completed at the correct 31 December 2026 cutoff. The second provider call timed out after the report evidence was available, and the endpoint returned HTTP 504. Unsupported profitability was unattempted. The runner recorded eight dispatches and **27.345 seconds**. It reported **140.53 neurons** from responses with usage data. The timed-out request's consumption is unknown.

### Early completion and recovery

After a validated tool batch, the Worker uses the same report assembly and coverage checks to decide whether the facts, scope, and required tables or charts are complete. It returns that report without another inference request. Incomplete evidence, ambiguous scope or unresolved detail can still require the next tool round or a model selection. The signed context continues to derive from eligible executed tools. A timed-out or failed provider call after useful tool results now yields a deterministic report when possible. Incomplete responses stay partial, and a timeout with no useful data retains HTTP 504. Recovery remains subject to the 30-second turn deadline and the existing admission and inference limits.

The acceptance runner records the completion path, additional dispatched requests and a sanitized interruption code when failure follows tool execution. It counts a timed-out dispatch as a provider attempt without assigning an unknown token or neuron value. A timed-out upstream request may still consume allowance. The admission hook remains before inference, and the existing four-request per-turn cap stays in force for future durable quota enforcement.

The six-scenario replay passed the original acceptance checks with **four mocked dispatches** against real D1. The replay used Run 4's first tool batches. Each of the four LLM-backed turns used one request. The signed monthly follow-up and standalone unsupported profitability each used zero.

### Final genuine acceptance and M3 closeout

Run 5 passed all six original assertions with HTTP 200 on every turn, using the loopback acceptance Worker, local D1 and the live GLM-4.7-Flash binding. The report was checked for credentials and sensitive payloads and archived byte-for-byte. Its SHA-256 is `3a195149a4a7a647ee04c54f56fd9408cb9f93b761a6e925449dfc76ac0ddbe8`. [Archived Run 5 report](../experiments/agent-acceptance/results/full-agent-live-v5-original.json)

| Scenario | Result | Provider requests | Runner latency |
| --- | --- | ---: | ---: |
| Annual financial summary | Passed | 1 | 2,983 ms |
| Contextual profit drivers | Passed | 1 | 1,971 ms |
| Signed monthly margin follow-up | Passed | 0 | 16 ms |
| Customer concentration and budget variance | Passed | 1 | 735 ms |
| Overdue invoices and receivables aging | Passed | 1 | 1,297 ms |
| Unsupported customer profitability | Passed | 0 | 9 ms |

The runner recorded **7.013 seconds** total and **59.97 neurons** across four provider requests. Mean per-turn wall time was **1.17 seconds** across all six turns and **1.75 seconds** across the four LLM-backed turns. All four returned as soon as the first tool batch provided sufficient evidence. No additional synthesis calls were recorded.

Compared with Run 2 on the same six scenarios, total runtime fell from **23.286 to 7.013 seconds** (69.9%), provider requests from **10 to 4** (60%), and reported neurons from **173.57 to 59.97** (65.5%). Acceptance rose from **3/6 to 6/6**. [Archived Run 2 report](../experiments/agent-acceptance/results/full-agent-live-v2-original.json)

**Remaining limitations.** These measurements describe six sequential turns against the synthetic ledger. Hosted latency and throughput, broader question coverage, and provider repeatability remain unverified. A first-request provider stall can still return a timeout. Public use remains gated on Turnstile, durable quotas, a secure visitor cookie, and hosted allowance and resource checks.

### M4 handoff

- Build the shared shell and the Ask FinSight and Financial Overview workspaces using the existing routes and contracts. Use `GET /api/status` for dataset readiness and render verified metrics, charts, tables, and provenance from API responses. [Workspace design](02-ui-ux.md), [M4 acceptance criteria](04-implementation-plan.md), [Assistant contract](../src/shared/assistant.ts), [Overview contract](../src/shared/analytics.ts)
- Verify the UI against local D1 with scripted provider responses. Cover answered, partial, clarification and unsupported outcomes, along with disabled, quota, timeout and retry states. Preserve the thread ID, visitor cookie and signed context token across follow-ups, and start fresh context for a new conversation. [Local setup and Ask API](../README.md#ask-finsight)

### M4 workspace verification

Financial Overview and Ask FinSight use the existing Worker endpoints. The Overview provides URL-backed periods and comparisons, a four-metric strip, monthly performance and expenses, customer concentration, budget variance and aging. Its contextual links prefill a question and its period for review before submission. Ask FinSight keeps browser-local history and signed context, presents verified metrics and visuals in a report column, and renders provider, quota and timeout states from the typed contract. [M4 design references](02-ui-ux.md#m4-reference-hierarchy)

The local suite passed 32 unit and fixture tests and 73 workerd D1 integration tests. Three workspace regressions rendered components using actual Worker responses. They checked KPI figures, expense variance, separate receivables cutoff, partial-month unavailability, and a scripted Ask response with verified charts, tables and tool provenance. The M3 acceptance archive retains its original SHA-256. This implementation made zero genuine inference requests and changed frontend files only, alongside documentation, tests and the Lucide dependency.

The automated workspace checks used React server rendering and local D1. The browser access host was unavailable, headless Chromium could not initialize its local socket, and the sandbox denied loopback for Wrangler. Genuine local browser evidence came from the owner’s separate review recorded below. The approved font families are configured with local fallbacks. Charts use SVG with companion tables because the sandbox could not retrieve Recharts from the package registry.

#### M4 visual refinement

- The Overview retains the unified KPI strip. It labels comparisons with the API's actual baseline dates, gives the performance chart more room, and uses independent panel stacks. The receivables bars compare overdue and outstanding balances on the same scale, with explicitly labelled API amounts and invoice counts alongside them.
- Ask FinSight puts the tagline, composer and editable questions in one central composition. Active conversations keep the sticky composer where viewport height permits. The existing `GET /api/status` reports disabled and restricted sessions using the same access check as `POST /api/ask`. The status read never calls the provider. Signed context, history and the Ask access policy are unchanged.
- Source-level accessibility checks covered contrast, focus styles, chart disclosures, control targets, and the layout rules at 1920, 1440, 1366, 768 and 390 CSS pixels. Sampled chart and table text reached at least 4.88:1, and the input boundary measured 3.47:1 on white. Hover tooltips use exact ledger values and can be hovered or dismissed with Escape. The data tables remain available through keyboard-operable disclosures. Browser verification of these interactions and independent table scrolling is still pending because the browser host and loopback restrictions persisted. [WCAG 2.2 reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), [Content on hover or focus](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html), [Target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)

Lint, TypeScript, 35 unit and fixture tests, 74 local D1 integration tests, and the production build with a Wrangler dry run passed. Added regressions cover chart bucket selection and value formatting, the empty composer’s disabled state, the actual baseline and overdue amount, and access reporting without inference. The archived M3 report still matches the original byte-for-byte.

#### M4 owner-operated browser acceptance and correction

The owner confirmed genuine Workers AI responses through the authenticated local browser. The 2026 annual answer returned £386,487.20 operating profit and £1,032,418.20 invoiced revenue. The next turn returned the correct £185,637.80 year-over-year profit decrease and reconciled driver table with the 2026 target and 2025 baseline. The third turn, “Show me the monthly operating margins for the target period,” returned partial with January through March metrics and no chart or table despite showing the correct margin tool and 2026 period. The owner also reported horizontal sidebar overflow with a long conversation title and a composer close to the lower viewport edge.

The exact question sequence reproduced the partial response with mocked inference against real local D1. The wording missed two checks. The monthly intent matched singular “margin,” and direct signed comparison-role resolution required the narrower Run 5 wording, “monthly operating margin breakdown for the target period in that comparison.” The generic fallback displayed the first three verified facts and had no chart or table requirements. The failure was present in the API response before rendering. The replay verified that D1 supplied all twelve values and that the signed comparison retained both periods. The owner’s live provider final response was unavailable for inspection, so its exact synthesis failure category remains unknown. [Original Run 5 report](../experiments/agent-acceptance/results/full-agent-live-v5-original.json)

- Monthly margin requests recognise plural forms and common month-by-month phrasing. A standalone comparison follow-up reuses the signed target or baseline and returns the verified monthly operating performance table and operating margin chart by default. Complete bucket coverage is checked before reporting success. When evidence is incomplete, the verified portion stays visible and the report explains its partial status.
- Reports use concise headlines and separate reporting dates from figures. The comparison headline carries the verified profit change once, and the findings highlight the largest measured contributions supported by the bridge. Chart alternatives, readable monthly table labels and calculation provenance remain available.
- Conversation titles truncate within the sidebar while retaining their full button names. The history list scrolls independently of New conversation. The active composer fills the remaining viewport through the layout and reserves scroll space using its measured height. It accounts for the visual viewport when the question field has focus.

The original acceptance assertions, reports and dataset were preserved. The browser replay used one mocked provider request for the annual summary, one for the profit drivers and zero for the signed monthly follow-up. The original six-scenario replay retained request counts of `[1, 1, 0, 1, 1, 0]`. Lint, TypeScript, 36 unit and fixture tests, 77 local D1 integration tests, all eight mocked feasibility scenarios, ten safeguard and scoring tests, Vite production build and Wrangler dry runs for the default and acceptance environments passed. This correction made zero genuine inference requests.

#### M4 closeout and M5 handoff

The owner reviewed screenshots from the authenticated local acceptance browser after the corrections. The three-turn conversation used genuine Workers AI with the local D1 ledger. This evidence is separate from the mocked regressions and the archived M3 runner results.

| Owner-confirmed check | Result |
| --- | --- |
| 2026 financial summary | £386,487.20 operating profit and £1,032,418.20 invoiced revenue. |
| Contextual profit drivers | £185,637.80 decrease in operating profit, with a reconciled drivers table. The target was 2026 and the baseline was 2025. |
| Monthly operating margin follow-up | All 12 months of the retained 2026 target appeared in the operating margin chart and monthly operating performance table. |
| Conversation presentation | The sidebar stopped overflowing horizontally, long conversation titles truncated, and the owner approved the improved report presentation. |

**M4 implementation is closed.** The following checks carry into M5 integration QA. The screenshot review covers the visible results above. Device-specific interactions and accessibility still need hands-on verification.

- On a short laptop viewport and a phone, verify that the active composer and **Send** remain visible and usable, including with the phone keyboard open. Confirm that history and wide tables scroll independently, **New conversation** remains reachable, and the final report disclosure can scroll clear of the composer. Cover tablet layout and browser zoom during the responsive checks.
- Verify keyboard navigation and focus recovery, the full accessible names of truncated titles, screen-reader announcements, chart tooltips and keyboard-accessible data, disclosures, contrast and control target sizes.
- Verify Turnstile and durable global and per-visitor quotas, including concurrent requests, and exercise disabled AI, failure, timeout, quota and retry states with controlled tests. Hosted verification remains in M6. [M5 acceptance criteria](04-implementation-plan.md#acceptance-matrix)

## M5 public security and integration QA

The default configuration leaves AI disabled. The acceptance configuration still requires loopback and the operator credential. The public route requires the configured HTTPS origin, valid public security settings, a signed Secure browser cookie, and successful Siteverify before D1 can admit a turn. Production test keys, invalid host and action, expired challenges, and missing or invalid visitor cookies fail closed. Timing out or failing verification prevents inference. Signed conversation scope and the inference limits remain in place.

Migration `0002_ask_admissions.sql` adds one admission table with unique request and challenge replay keys and indexed usage windows. A guarded insert in one D1 batch records de-duplication and all quota scopes together. This replaces the planned separate counter upserts with indexed counts over the same admission rows. Limits are 25 global and four per browser per UTC day, with the existing planned burst cap of two per browser per UTC minute. Replay state survives a Worker restart. Bounded cleanup purges rows older than 48 hours, and expired request IDs are rejected before verification. Cookies identify browsers, so the global cap also applies after a cookie reset. [Architecture and retention](03-architecture.md#abuse-controls-and-launch-budget)

The composer loads Turnstile only in a configured public session. It preserves drafts on failure, refreshes verification after submission, reports the authoritative remaining daily allowance when supplied, and distinguishes browser quota, global quota, provider quota, and timeout. Requests with an unknown admission outcome retain their request ID for a manual retry. The existing report column and chart alternatives are preserved. Period cells keep full month names on one line inside keyboard-focusable horizontal table regions.

### Local verification

- Lint, strict TypeScript, **37 unit and fixture tests**, **126 real local D1 integration tests**, **8 mocked feasibility scenarios**, and **10 feasibility safeguard and scoring tests** passed. The six-scenario replay retained the original acceptance assertions and provider counts. The Vite build, default and acceptance Wrangler dry runs, and offline acceptance plan passed.
- Concurrent tests issued multiple admissions together through one workerd D1 instance. Two attempts succeeded at the minute cap, and a second concurrent burst stopped the same visitor at four daily turns. Five visitors competing for the last two global slots stopped at exactly 25 accepted turns. In separate trials, four simultaneous submissions sharing a request ID or challenge digest produced one admission and one provider dispatch. Query plans used the time and visitor/time indexes for quota counts.
- Tests covered midnight rollover, expired IDs and bounded retention, rollback on a failed D1 transaction, and a lost commit acknowledgement that still blocked re-dispatch. Provider failure and the existing 12-second timeout each consumed one reservation and one attempt, with unknown usage left absent. The charged signed monthly follow-up used zero provider dispatches. The hosted admission-check setting exercised quotas with no ability to invoke inference.
- The local Wrangler migration CLI could not open a loopback listener in this workspace. The integration suite applied both migrations and imported and reconciled the dataset in the socket-free workerd D1 runtime. The archived live Run 5 report and feasibility evidence were preserved. M5 used zero genuine inference calls. [Run 5 archive](../experiments/agent-acceptance/results/full-agent-live-v5-original.json)

### Browser QA handoff into M6

The browser access host remained unavailable. Automated markup checks covered the public verification state, draft availability, the chart description, data disclosure and focusable period tables. Live Turnstile widget behavior, touch and keyboard interaction, sticky composer reachability with the phone keyboard open, focus and screen-reader announcements, and zoom and scroll behavior still require real browsers. The M4 owner screenshots remain the evidence for the earlier visual and financial review.

The hosted security and resource evidence is recorded in the closeout below. Physical mobile and accessibility checks remain open. [M6 runbook](../README.md#m6-deployment-preparation)

### M6 remote ledger query compatibility

The owner reported that both production migrations succeeded. Import and verification failed when Wrangler printed bulk import progress ahead of its JSON output. The pinned Wrangler’s remote `--file` route calls D1’s import endpoint and returns import statistics. Reconciliation and snapshot publication require statement rows, including `SELECT` and `RETURNING` results.

The ledger CLI now uses Wrangler’s remote `--command --json` query path. It sends sequential batches of at most 10 statements and 24,000 SQL bytes, and validates the response count, success status and row structure before continuing. Local execution still uses a SQL file. A simulated interruption after a write batch committed left the local D1 snapshot in `loading`. The next run resumed it, reconciled the rows and totals, and published it. Verification and repeat import then performed only reads.

Lint, TypeScript, 51 unit and fixture tests, and 127 real local D1 integration tests passed. The new regressions covered command selection, batch limits and order, malformed JSON, import statistics, unsuccessful queries, and resumed ingestion through the mocked Wrangler query path. This fix did not access production. The owner can rerun import and verification against the existing migrated database using the same approved snapshot. [M6 import and verification](../README.md#m6-deployment-preparation)

### M6 hosted Turnstile initialization correction

The hosted verification-only page received the expected widget configuration, and the browser downloaded the API script. The frontend loaded the script asynchronously and then called `turnstile.ready()`. That combination can throw even after the browser’s script load event. The catch set the composer to unavailable before rendering, and Retry reused the loaded API and repeated the same call. This matches the warning reported from the hosted browser.

The loader now registers Cloudflare’s explicit `onload` callback before appending the script. Concurrent mounts share one script load and each widget waits for its container to be connected. Cleanup removes the widget and ignores late callbacks. A failed script load can retry with a new callback, while a widget retry reuses an already initialized API. Console diagnostics record failure stages and six-digit Turnstile callback codes. They omit challenge tokens, keys, and raw exceptions. [Cloudflare explicit rendering](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/), [Turnstile error codes](https://developers.cloudflare.com/turnstile/troubleshooting/client-side-errors/error-codes/)

Lint, TypeScript, 57 unit and fixture tests, 127 local D1 integration tests, the Vite production build and both Wrangler dry runs passed. The six lifecycle cases simulated delayed readiness, mount and cleanup ordering, failures and retries, and sanitized diagnostics. The subsequent hosted verification passed as recorded below.

## M6 production closeout

The owner deployed the single Worker with static assets, production D1 and Workers AI. The live public release uses `AI_MODE=public`, `AI_ENABLED=true` and `AI_ADMISSION_CHECKS=false`, with DB binding `DB`, AI binding `AI`, GLM-4.7-Flash, and Managed Turnstile action `ask_finsight` on the exact production hostname. The acceptance operator credential is limited to loopback. Production secrets live in Worker secret bindings. [Live Financial Overview](https://finsight-ai.maliq-abbas123.workers.dev/overview), [Live Ask FinSight](https://finsight-ai.maliq-abbas123.workers.dev/ask), [Production configuration](../README.md#m6-deployment-preparation)

Both production migrations applied. Remote `db:import` and `db:verify` reconciled the approved snapshot `2026.12-v1` after the ledger CLI switched to ordered `--remote --command --json` query batches. The remote Wrangler output records the approved digest in `ready` state and the control totals of **£2,124,878.20 invoiced revenue**, **£1,166,266.00 operating expenses**, and **£2,016,045.59 each in receipts and payment allocations**. The approved manifest contains 404 invoices and 638 invoice lines. [Ledger manifest](../data/demo/manifest.json), [Remote ledger fix](#m6-remote-ledger-query-compatibility)

The explicit widget-readiness callback resolved the hosted Turnstile initialization defect. The production Siteverify fix retained `redirect: "manual"` because the Worker’s 2026-12-07 compatibility date lacks `redirect: "error"` support without an opt-in flag. The request goes to the fixed Cloudflare Siteverify URL, and the Worker rejects non-2xx responses before parsing, reservation or dispatch. The regression tests cover 302, 307 and 308 responses, including a success-shaped body. They verify one request to Siteverify, no request to the redirect destination, no D1 quota reservation and no inference. [Widget initialization fix](#m6-hosted-turnstile-initialization-correction), [Workers redirect compatibility](https://developers.cloudflare.com/workers/runtime-apis/request/#redirect-handling)

### Hosted browser and inference evidence

The owner confirmed the hosted browser verification flow and the hosted global quota check. At global exhaustion the API returns HTTP 429 with `global_daily_limit` and `Retry-After` for the UTC window. The browser used one quota reservation in earlier verification-only testing. Its allowance then decreased from three to zero across the three admitted financial turns.

The following three questions ran sequentially in the same hosted conversation on **19 December 2026**. The owner’s production browser screenshots established the financial results against the reconciled ledger.

| Hosted question | Verified result |
| --- | --- |
| “What was our operating profit and invoiced revenue in 2026?” | January–December 2026. **£386,487.20** operating profit and **£1,032,418.20** invoiced revenue. |
| “How did operating profit change versus the same period a year earlier? Show the financial drivers in a table.” | Operating profit decreased **£185,637.80**. January–December 2026 was the target and January–December 2025 the baseline. The table included all **10** reconciled drivers. Payroll was the largest negative contribution at **−£58,800.00**. |
| “Show me the monthly operating margins for the target period in that comparison.” | The follow-up retained January–December 2026. It rendered a margin line chart and **12** table rows with revenue, expenses, operating profit and operating margin. January was **42.11%**, August **8.67%** and December **28.34%**. |

This host-specific smoke test is separate from the earlier loopback Run 5. Exact hosted provider dispatch counts and per-turn latency were not independently recorded. The Workers AI dashboard showed genuine GLM-4.7-Flash usage and **14.11 neurons at capture time**. Finalized consumption for the three turns was unavailable. [Earlier loopback Run 5 report](../experiments/agent-acceptance/results/full-agent-live-v5-original.json)

### Dashboard snapshot and operating limits

Owner-provided Cloudflare dashboard screenshots span multiple deployment versions.

| Dashboard metric | Observed |
| --- | ---: |
| Worker invocations | 22 |
| Runtime exceptions | 0 |
| Request duration P99 | 3.78 s |
| Median CPU time | 4 ms |
| Reported CPU time P99 | 22 ms |
| Startup P99 | 74 ms |
| Memory P99 | 5.09 MB |

Workers Free documents a **10 ms CPU limit per HTTP request**. Cloudflare allows some flexibility for infrequent overages. Sustained overages can terminate requests with error 1102 and appear as `exceededCpu`. Monitor CPU and outcomes by deployment version. This mixed-version sample leaves sustained throughput and scalability unverified. The public caps remain 25 accepted turns per UTC day globally, four per UTC day per browser, and two per UTC minute per browser. Existing turn limits allow four provider requests, three tool rounds and four tool executions, with a 12-second provider deadline and a 30-second turn deadline. [Workers CPU limits](https://developers.cloudflare.com/workers/platform/limits/#cpu-time), [Admission and limits](03-architecture.md#abuse-controls-and-launch-budget)

### Closeout verification and follow-through

- Lint, strict TypeScript, **57 unit and fixture tests**, **130 real local D1 integration tests**, Vite production build, both Wrangler dry-run builds, and `git diff --check` passed. Closeout ran no additional genuine inference and made no deployment.
- Git ignores `.env.production`, `.dev.vars.acceptance`, `wrangler.production.jsonc` and local D1 state under `.wrangler/`. The Git index contains the placeholder environment example. The index scan found no configured credential values, and the sensitive configuration and local database files are excluded.
- To disable public inference, set `AI_ENABLED=false` and `AI_ADMISSION_CHECKS=false` and redeploy when authorized, or roll back to the recorded AI-off Worker version. Confirm Ask is disabled and Overview still serves the ready snapshot. Keep D1 migrations and data in place. [Recovery procedure](../README.md#recovery-and-redeployment)
- Keep the following physical-device and accessibility checks open. Verify the mobile keyboard and sticky composer, Send and disclosure reachability, independent table and history scrolling, focus order and recovery, screen-reader announcements, chart data alternatives and interactions, and zoom and contrast behavior.
