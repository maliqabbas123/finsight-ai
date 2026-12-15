# 05 · Progress and release prerequisites

**Status as of December 16, 2026.** **M2 is complete and M3 is ready to begin locally.** Hosted verification remains pending.

## Verified evidence

| Evidence | Recorded result |
| --- | --- |
| Genuine Workers AI feasibility experiment | GLM-4.7-Flash scored **7/8** on the original run. **13 genuine calls**, **28.722 seconds**, approximately **100.85 neurons**, no recorded provider errors. |
| Offline rescore | **8/8** with no additional provider requests. The original follow-up chose the right tool, used the correct January period and returned Alder Labs at $6,200. The old assertion could not match the newline between the two labeled lines. |
| Prior local experiment verification | **8/8** mocked scenarios, **7/7** safeguard tests and **3/3** scoring regression tests passed. |
| Specification | Reviewed official technical documentation and calculated the proposed palette's contrast. |
| M1 local verification | Lint and strict TypeScript checking passed. All nine fixture tests and three integration tests passed. The Vite production build and Wrangler Worker dry-run build passed. |
| M2 local verification | Lint and strict TypeScript checking passed. All 17 unit and fixture tests and 15 real local D1 integration tests passed, including the M1 regression suites. The Vite production build and Wrangler Worker dry-run build passed. |

Keep the [original live report](../experiments/workers-ai/results/glm-live-original.json) and [separate offline rescore](../experiments/workers-ai/results/glm-offline-rescore.json) unchanged. The [experiment README](../experiments/workers-ai/README.md) documents its sample, measurements and reproduction. The results support approval of GLM-4.7-Flash for V1 and demonstrate tool selection, argument generation, multi-tool use, context, numeric grounding, clarification and rejection of the tested injection. They leave repeatability, application performance, real accounting data and broader attack resistance unverified.

## Implementation status

| Milestone | Status | Next deliverable or dependency |
| --- | --- | --- |
| M1 · Foundation and ingestion | Complete | One-package scaffold, pinned lockfile, deterministic export, migration and reconciled local D1 import |
| M2 · Shared analytics | Complete | All twelve domains, typed Overview API and deterministic local D1 reconciliation |
| M3 · Agent and API | Ready | Real transport adapter and mocked end-to-end tool execution |
| M4 · Workspaces | Pending M3 | Ask FinSight report UI and Financial Overview |
| M5 · Integration and review | Pending M4 | Durable quotas, visual/accessibility checks and production build |
| M6 · Hosted release | Pending M5 and owner authorization | Existing-account setup, hosted acceptance, rollback and closeout |

## Decisions and follow-through

| Item | Decision or open dependency |
| --- | --- |
| Hosting | One Worker with static assets and D1 is the selected baseline. Confirm the existing Cloudflare account, its plan and remaining allowances, and choose between its `workers.dev` hostname and a domain already available to the owner. |
| Provider interface | Use the tested Chat Completions REST contract. Production needs an account-scoped Workers AI token in Worker secrets. Native binding remains a future option if token management becomes a deployment issue. |
| Accounting assumptions | Fixed reporting date is 31 December 2026. V1 models accrual flows and received-payment allocations on synthetic GBP data. The M1 generator and release manifest define the seeded narratives and control totals. |
| Partial periods and budget | Custom ranges work for actuals. A monthly budget alone cannot establish a valid partial-month target. Present budget as unavailable and offer the whole-month range. |
| Quotas | Adopt the proposed conservative starting caps for implementation. Confirm account-wide neuron headroom and adjust caps against hosted app usage before enabling public AI. The pre-application inference fixture is smaller than the planned tool catalog and context. |
| Deploy and recovery | Create D1 and a Turnstile widget only when authorized, set host/action, provide secrets, and verify the expected rollback and AI-off workflow. Confirm the deployment identity has the required access. |
| Repository state | M1 is committed locally as `14fc224` on `main`. The M2 staging attempt failed at `.git/index.lock` because Git metadata is mounted read-only in this workspace. M2 files are ready to commit from a writable checkout. |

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
- **Hosted evidence is pending.** The saved feasibility trial used tiny USD fixtures and three tools. The GBP analytics layer now has local verification. The agent's richer tool set, UI accessibility and public deployment still require their own verification. The release gates in the [implementation plan](04-implementation-plan.md) are prospective.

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

There is no local blocker to M3. Public AI release still depends on verified free-tier headroom, hosted controls and genuine application acceptance.
