# FinSight AI

**Clarity behind every number.**

FinSight AI is a planned conversational financial intelligence demo for businesses, accounting firms and finance teams. Its flagship workspace, **Ask FinSight**, will answer financial questions by querying verified data and showing where each figure came from. **Financial Overview** will use the same calculations to report performance, customer revenue, budgets and outstanding receivables.

The demo represents **Alder & Finch Consulting Ltd.**, a fictional UK professional services business. Its synthetic GBP records cover January 2025 to December 2026. The fixed reporting date is 31 December 2026. FinSight complements DocFlow AI by focusing on analysis of structured exports.

## Current status

**M1 is complete.** The React/Vite shell, TypeScript Worker, D1 migration and validated synthetic snapshot are ready for M2. The Worker exposes a local dataset readiness check at `GET /api/status`. Cloud resources, financial analytics and public deployment are pending.

**GLM-4.7-Flash** is the approved V1 model. The original Workers AI feasibility run scored **7/8** over **13 inference requests**, taking **28.722 seconds** and about **100.85 neurons**. The only failure was an assertion that rejected a valid multiline answer. A separate offline rescore passed **8/8** using the same evidence and zero additional inference. The trial used a small synthetic fixture. Refer to the [experiment and original evidence](experiments/workers-ai/README.md) and the [progress record](docs/05-progress.md).

## Local setup

Use Node.js 24 and npm 11. The checked-in Wrangler configuration uses a local-only placeholder D1 ID. M1 needs no secrets. `.dev.vars.example` shows the default AI-off setting.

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
- `npm run check` runs lint, TypeScript checking and the nine fixture tests. `npm run test:d1` applies the migration to disposable, real local D1 instances in `workerd` and tests import, reconciliation, repeat import, interruption recovery and constraint enforcement. `npm run build` builds the frontend and performs a local Wrangler Worker build with `--dry-run`.

The snapshot includes 20 customers, 404 invoices, 638 invoice lines and 431 receipts allocated across 432 rows. The 31 December 2026 balance was **£108,832.61** across all five aging buckets. Full control totals and verification results are in [Progress](docs/05-progress.md).

## Documentation

| File | Purpose |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Implementation guardrails |
| [Requirements](docs/01-requirements.md) | Product scope, analytical domains and accounting rules |
| [UI/UX](docs/02-ui-ux.md) | Workspace behavior, visual system and accessibility |
| [Architecture](docs/03-architecture.md) | Data model, ingestion, API, agent and deployment decisions |
| [Implementation plan](docs/04-implementation-plan.md) | Milestones and acceptance checks |
| [Progress](docs/05-progress.md) | Evidence, risks and prerequisites |
