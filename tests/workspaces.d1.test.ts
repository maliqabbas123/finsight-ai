import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { loadLedger } from "../scripts/import-ledger.ts";
import type { OverviewReport } from "../src/shared/analytics.ts";
import type { AskResponse } from "../src/shared/assistant.ts";
import { AnswerReport } from "../src/web/answer-report.tsx";
import { overviewParams, readFilters } from "../src/web/finance.ts";
import { OverviewReportView } from "../src/web/overview.tsx";
import worker from "../src/worker/index.ts";
import { scripted, toolCall, toolReply } from "./agent-fixtures.ts";
import { createLocalD1 } from "./d1/runtime.ts";

let local: Awaited<ReturnType<typeof createLocalD1>>;
beforeAll(async () => {
  local = await createLocalD1();
  await local.migrate();
  await loadLedger(local.execute, JSON.parse(readFileSync("data/demo/ledger.json", "utf8")),
    JSON.parse(readFileSync("data/demo/manifest.json", "utf8")));
});
afterAll(async () => { await local?.close(); });

it("renders the Overview API's exact GBP figures, variance states, and scoped drill-in links", async () => {
  const filters = readFilters(new URLSearchParams("period=2026&comparison=year-over-year&asOf=2026-12-31"));
  const response = await worker.fetch(new Request("http://127.0.0.1/api/overview?" + overviewParams(filters)), { DB: local.db });
  expect(response.status).toBe(200);
  const report = await response.json() as OverviewReport;
  if (report.status !== "available") throw new Error("Expected a covered report.");
  const html = renderToStaticMarkup(createElement(OverviewReportView, { report, filters, apply: () => undefined }));
  expect(html).toContain("£1,032,418.20");
  expect(html).toContain("£386,487.20");
  expect(html).toContain("£108,832.61");
  expect(html).toContain("Unfavorable");
  expect(html).toContain("Jan 2026");
  expect(html).toContain("Top customer’s share of company revenue");
  expect(html).toContain("period=2026");
  expect(html).toContain("31 Dec 2026");
  expect(html).toContain("Baseline · 1 Jan 2025 – 31 Dec 2025");
  expect(html).toContain("£48,949.34");
  expect(html).toContain("included in outstanding");
});

it("reports the current Ask access on status reads without using the provider", async () => {
  const ai = scripted();
  const key = "test-preview-operator-key-1234567890";
  const enabled = { DB: local.db, AI: ai, AI_ENABLED: "true", AI_MODE: "acceptance", FINSIGHT_ACCEPTANCE_KEY: key, FINSIGHT_CONTEXT_KEY: "test-preview-context-key-1234567890" };
  const localStatus = "http://127.0.0.1/api/status";
  const auth = { Authorization: "Bearer " + key };
  const disabled = await worker.fetch(new Request(localStatus), { DB: local.db });
  expect(await disabled.json()).toMatchObject({ status: "ready", askAccess: "ai_disabled" });
  const restricted = await worker.fetch(new Request(localStatus), enabled);
  expect(await restricted.json()).toMatchObject({ askAccess: "forbidden" });
  const crossSite = await worker.fetch(new Request(localStatus, { headers: { ...auth, Origin: "https://example.com" } }), enabled);
  expect(await crossSite.json()).toMatchObject({ askAccess: "forbidden" });
  const available = await worker.fetch(new Request(localStatus, { headers: auth }), enabled);
  const text = await available.text();
  expect(JSON.parse(text)).toMatchObject({ askAccess: "available" });
  expect(text).not.toContain(key);
  expect(text).not.toContain(enabled.FINSIGHT_CONTEXT_KEY);
  expect(ai.run).not.toHaveBeenCalled();
});

it("renders no budget figure for a partial month and keeps the receivables cutoff separate", async () => {
  const filters = readFilters(new URLSearchParams("start=2026-10-01&end=2026-10-20&asOf=2026-12-31"));
  const result = await worker.fetch(new Request("http://127.0.0.1/api/overview?" + overviewParams(filters)), { DB: local.db });
  const report = await result.json() as OverviewReport;
  if (report.status !== "available") throw new Error("Expected a covered report.");
  const html = renderToStaticMarkup(createElement(OverviewReportView, { report, filters, apply: () => undefined }));
  expect(html).toContain("Budget comparisons require complete calendar months.");
  expect(html).toContain("Invoice balances as of 31 Dec 2026");
  expect(html).toContain("2026-10-01..2026-10-20");
});

it("renders scoped charts and exact values from the Ask API and labels the scripted provider", async () => {
  const operator = "test-preview-operator-key-1234567890";
  const ai = scripted(toolReply(toolCall("get_operating_margin_trend", { period: "2026" })));
  const request = new Request("http://127.0.0.1/api/ask", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + operator },
    body: JSON.stringify({ threadId: "ui-review", question: "Show the monthly operating margin for 2026 in a table and a chart." }),
  });
  const response = await worker.fetch(request, { DB: local.db, AI: ai, AI_ENABLED: "true", AI_MODE: "acceptance",
    FINSIGHT_ACCEPTANCE_KEY: operator, FINSIGHT_CONTEXT_KEY: "test-preview-context-key-1234567890" });
  const answer = await response.json() as AskResponse;
  if (answer.status !== "answered") throw new Error("Expected a grounded report.");
  const html = renderToStaticMarkup(createElement(AnswerReport, { answer, mock: true }));
  expect(html).toContain("Scripted preview");
  expect(html).toContain("Monthly operating performance");
  expect(html).toContain('scope="row" class="period-column">January 2026');
  expect(html).toContain("Operating margin trend");
  expect(html).toContain('role="img" aria-label="Operating margin trend. Exact values are listed below."');
  expect(html).toMatch(/<summary>.*?View chart values/);
  expect(html).toContain('tabindex="0" role="region" aria-label="Operating margin trend values"');
  expect(html).toContain("42.11%");
  expect(html).toContain("get_operating_margin_trend");
  expect(html).toContain("Calculation details and provenance");
  expect(html).toContain("Synthetic GBP ledger");
  expect(html).not.toContain(operator);
  expect(response.headers.get("Set-Cookie")).toContain("HttpOnly");
  expect(answer.contextToken).toBeTruthy();
});
