import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Ask } from "../src/web/ask";
import { financialText, periodPhrase, reportDate, valueLabel } from "../src/web/finance";
import { chartBucket } from "../src/web/ui";

it("selects the correct month within the SVG plot rather than over axis labels", () => {
  expect(chartBucket(63, 64, 544, 12)).toBeNull();
  expect(chartBucket(64, 64, 544, 12)).toBe(0);
  expect(chartBucket(104, 64, 544, 12)).toBe(1);
  expect(chartBucket(543.9, 64, 544, 12)).toBe(11);
  expect(chartBucket(544, 64, 544, 12)).toBeNull();
  expect(chartBucket(64, 64, 64, 0)).toBeNull();
});

it("formats rendered financial dates and exact tooltip values for the UK", () => {
  expect(financialText("From 2026-09-01 to 2026-09-20")).toBe("From 1 Sept 2026 – 20 Sept 2026");
  expect(reportDate("2026-09")).toBe("Sept 2026");
  expect(periodPhrase("2026-09-01..2026-09-20")).toBe("from 1 September 2026 through 20 September 2026");
  expect(reportDate("Software")).toBe("Software");
  expect(valueLabel(4894934, "pence")).toBe("£48,949.34");
  expect(valueLabel(4211, "basis_points")).toBe("42.11%");
  expect(valueLabel(null, "pence")).toBe("Unavailable");
});

it("shows the empty Ask composition and blocks a prefilled draft while AI is disabled", () => {
  vi.stubGlobal("window", { location: { search: "?question=How+did+expenses+compare%3F&period=2026" } });
  try {
    const disabled = renderToStaticMarkup(createElement(Ask, { shell: (_, body) => body, availability: "ai_disabled" }));
    expect(disabled).toContain("Clarity behind every number.");
    expect(disabled).toContain("verified ledger records");
    expect(disabled).toContain("AI analysis is disabled in this environment.");
    expect(disabled).toContain("What share of revenue came from our top 5 customers for 2026?");
    expect(disabled).toContain("31 December 2026");
    expect(disabled).toMatch(/<button class="send-button"[^>]+disabled=""/);
    const available = renderToStaticMarkup(createElement(Ask, { shell: (_, body) => body, availability: "available" }));
    expect(available).toContain("How did expenses compare?");
    expect(available).not.toMatch(/<button class="send-button"[^>]+disabled=""/);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps a public draft editable while verification blocks Send", () => {
  vi.stubGlobal("window", { location: { search: "?question=Show+monthly+revenue." } });
  try {
    const html = renderToStaticMarkup(createElement(Ask, {
      shell: (_, body) => body, availability: "available",
      challenge: { siteKey: "0xsyntheticWidgetKeyForTests", action: "ask_finsight" },
    }));
    expect(html).toContain('<p role="status">Checking browser verification…</p>');
    expect(html).toContain(">Show monthly revenue.</textarea>");
    expect(html).not.toMatch(/<textarea[^>]+(?:disabled|readonly)=""/i);
    expect(html).toMatch(/<button class="send-button"[^>]+disabled=""/);
    expect(html).not.toContain("Analysing the ledger");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("retains the full history button name and separates history from the active composer", () => {
  const question = "Show the monthly operating profit and invoiced revenue by month for the full reporting year of 2026.";
  const thread = { id: "local-history", turns: [{ question, mock: true, answer: {
    status: "clarification", reason: "period", summary: "Which period should I use?",
    metrics: [], findings: [], charts: [], tables: [], tools: [], followUps: [],
    dataset: { company: "Alder & Finch Consulting Ltd.", coverageStart: "2025-01-01", coverageEnd: "2026-12-31", version: "test" },
  } }] };
  vi.stubGlobal("window", { location: { search: "?thread=local-history" } });
  vi.stubGlobal("localStorage", { getItem: () => JSON.stringify([thread]) });
  try {
    const html = renderToStaticMarkup(createElement(Ask, {
      shell: (activity, body) => createElement("div", null, activity, body), availability: "available",
    }));
    expect(html).toMatch(/New conversation<\/button><h2>Conversations<\/h2><ul>/);
    expect(html).toContain(`title="${question}"`);
    expect(html).toContain(`<span>${question}</span>`);
    expect(html).toContain("thread-column has-turns");
    expect(html.indexOf('class="composer-dock"')).toBeGreaterThan(html.indexOf('class="answer-report"'));
    expect(html).toContain('aria-label="Send question"');
  } finally {
    vi.unstubAllGlobals();
  }
});
