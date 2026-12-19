import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadLedger } from "../scripts/import-ledger";
import type { AskResponse } from "../src/shared/assistant";
import { openVisitor } from "../src/worker/agent/context";
import type { AskEnvironment } from "../src/worker/agent/endpoint";
import worker from "../src/worker/index";
import { scripted, toolCall, toolReply } from "./agent-fixtures";
import { createLocalD1 } from "./d1/runtime";

const hostname = "portfolio.example.com";
const origin = "https://" + hostname;
const operator = "test-acceptance-operator-key-1234567890";
const settings = {
  AI_MODE: "public", AI_ENABLED: "true",
  TURNSTILE_SITE_KEY: "0xsyntheticWidgetKeyForTests", TURNSTILE_SECRET_KEY: "0xsyntheticSecretKeyForTests",
  TURNSTILE_HOSTNAME: hostname, TURNSTILE_ACTION: "ask_finsight",
  FINSIGHT_VISITOR_KEY: "test-visitor-signing-key-123456789012",
  FINSIGHT_CONTEXT_KEY: "test-context-signing-key-123456789012",
  FINSIGHT_ACCEPTANCE_KEY: operator,
  AI_GLOBAL_DAILY_LIMIT: "25", AI_VISITOR_DAILY_LIMIT: "4", AI_VISITOR_MINUTE_LIMIT: "2",
};
const baseTime = Date.parse("2026-12-19T12:00:40Z");
const headline = "What was operating profit in 2026?";
let now: number;
let local: Awaited<ReturnType<typeof createLocalD1>>;
const acceptedVerification = (extra: object = {}) => Response.json({
  success: true, challenge_ts: new Date(now).toISOString(), hostname, action: settings.TURNSTILE_ACTION, ...extra,
});
const verify = vi.fn<typeof fetch>();

beforeAll(async () => {
  local = await createLocalD1();
  await local.migrate();
  await loadLedger(local.execute, JSON.parse(readFileSync("data/demo/ledger.json", "utf8")),
    JSON.parse(readFileSync("data/demo/manifest.json", "utf8")));
});
beforeEach(async () => {
  now = baseTime;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  verify.mockReset().mockImplementation(async () => acceptedVerification());
  vi.stubGlobal("fetch", verify);
  await local.execute(["DELETE FROM ask_admissions"]);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
afterAll(async () => { await local?.close(); });

function provider(...replies: unknown[]) {
  return scripted(...(replies.length ? replies : [toolReply(toolCall("get_financial_summary", { period: "2026" }))]));
}
const environment = (AI = provider(), extra: Partial<AskEnvironment> = {}): AskEnvironment =>
  ({ ...settings, DB: local.db, AI, ...extra });
const id = () => `${Date.now()}.${crypto.randomUUID()}`;
async function visitor() {
  return (await openVisitor(settings.FINSIGHT_VISITOR_KEY, null, true)).cookie.split(";")[0];
}

async function ask(env: AskEnvironment, cookie?: string, body: Record<string, unknown> = {}, address = origin, requestOrigin: string | null = origin) {
  const response = await worker.fetch(new Request(address + "/api/ask", {
    method: "POST", headers: {
      "Content-Type": "application/json", ...(cookie && { Cookie: cookie }),
      ...(requestOrigin && { Origin: requestOrigin }), Authorization: `Bearer ${operator}`,
    },
    body: JSON.stringify({
      threadId: "public-demo", requestId: id(), turnstileToken: crypto.randomUUID(), question: headline, ...body,
    }),
  }), env);
  return { response, answer: await response.json() as AskResponse };
}

async function rows() {
  const [result] = await local.execute(["SELECT * FROM ask_admissions ORDER BY accepted_at, request_id"]);
  return result;
}

// Each batch reaches this barrier through the real endpoint. workerd receives all D1
// batches concurrently in one instance, without the proxy's per-process serialization.
function concurrentDb(size: number): D1Database {
  const waiting: Array<{ statements: D1PreparedStatement[]; resolve: (result: unknown) => void; reject: (error: Error) => void }> = [];
  const batch = (statements: D1PreparedStatement[]) => {
    if (!(statements[0] as unknown as { sql: string }).sql.trimStart().startsWith("DELETE FROM ask_admissions")) {
      return local.db.batch(statements);
    }
    return new Promise((resolve, reject) => {
      waiting.push({ statements, resolve, reject });
      if (waiting.length !== size) return;
      void local.parallelBatches(waiting.map((entry) => entry.statements)).then((results) => {
        for (const [index, result] of results.entries()) {
          if (result.ok) waiting[index].resolve(result.results);
          else waiting[index].reject(new Error("Concurrent D1 batch failed"));
        }
      }).catch((error: Error) => waiting.forEach((entry) => entry.reject(error)));
    });
  };
  return { prepare: local.db.prepare, batch } as D1Database;
}

async function seed(count: number, sameVisitor?: string) {
  const insert = `INSERT INTO ask_admissions VALUES (?, ?, ?, ?)`;
  await local.db.batch(Array.from({ length: count }, (_, index) => local.db.prepare(insert).bind(
    "seed-" + index, String(index).padStart(64, "0"), sameVisitor ?? String(index).padStart(64, "0"), now - 120_000,
  )));
}

describe("public security gate", () => {
  it("issues a Secure, host-only HttpOnly visitor cookie and only the public widget configuration on status", async () => {
    const ai = provider();
    const env = environment(ai);
    const status = await worker.fetch(new Request(origin + "/api/status"), env);
    const setCookie = status.headers.get("Set-Cookie")!;
    expect(setCookie).toMatch(/^__Secure-finsight_visitor=.*; HttpOnly; Secure; SameSite=Lax; Path=\/api; Max-Age=604800$/);
    expect(setCookie).not.toContain("Domain=");
    const json = await status.text();
    expect(JSON.parse(json)).toMatchObject({ askAccess: "available", turnstile: { siteKey: settings.TURNSTILE_SITE_KEY, action: settings.TURNSTILE_ACTION } });
    for (const secret of [settings.TURNSTILE_SECRET_KEY, settings.FINSIGHT_VISITOR_KEY, settings.FINSIGHT_CONTEXT_KEY, operator]) {
      expect(json).not.toContain(secret);
    }
    expect(ai.run).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
    const repeated = await worker.fetch(new Request(origin + "/api/status", { headers: { Cookie: setCookie.split(";")[0] } }), env);
    expect(repeated.headers.get("Set-Cookie")).toBeNull();
  });

  it.each([
    { AI_MODE: undefined }, { AI_MODE: "disabled" }, { AI_ENABLED: "false" }, { AI: undefined },
    { TURNSTILE_SITE_KEY: undefined }, { TURNSTILE_SECRET_KEY: undefined }, { TURNSTILE_HOSTNAME: "localhost" },
    { TURNSTILE_ACTION: "invalid action" }, { FINSIGHT_VISITOR_KEY: "short" }, { FINSIGHT_CONTEXT_KEY: settings.FINSIGHT_VISITOR_KEY },
    { TURNSTILE_SITE_KEY: "3x00000000000000000000FF" }, { TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" },
    { AI_GLOBAL_DAILY_LIMIT: "26" }, { AI_VISITOR_DAILY_LIMIT: "0" }, { AI_VISITOR_MINUTE_LIMIT: undefined },
  ])("fails disabled for an incomplete or unsafe config %#", async (extra) => {
    const ai = provider();
    const { response, answer } = await ask(environment(ai, extra), await visitor());
    expect(response.status).toBe(503);
    expect(answer).toMatchObject({ status: "error", code: "ai_disabled", telemetry: { providerCalls: 0 } });
    expect(ai.run).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });

  it("enforces same-origin HTTPS and grants a production bearer no acceptance bypass", async () => {
    const ai = provider();
    const cookie = await visitor();
    const env = environment(ai);
    await expect(ask(env, cookie, {}, "http://" + hostname, "http://" + hostname)).resolves.toMatchObject({ answer: { code: "forbidden" } });
    await expect(ask(env, cookie, {}, origin, "https://cross.example")).resolves.toMatchObject({ answer: { code: "forbidden" } });
    await expect(ask(env, cookie, {}, origin, null)).resolves.toMatchObject({ answer: { code: "forbidden" } });
    await expect(ask(environment(ai, { AI_MODE: "acceptance" }), cookie)).resolves.toMatchObject({ answer: { code: "forbidden" } });
    await expect(ask(env, cookie, { turnstileToken: undefined })).resolves.toMatchObject({ answer: { code: "challenge_required" } });
    expect(verify).not.toHaveBeenCalled();
    expect(ai.run).not.toHaveBeenCalled();
  });

  it("can exercise hosted admission with AI off and refuses conflicting enablement", async () => {
    const ai = provider();
    const cookie = await visitor();
    const env = environment(ai, { AI_ENABLED: "false", AI_ADMISSION_CHECKS: "true", AI_GLOBAL_DAILY_LIMIT: "1" });
    const first = await ask(env, cookie);
    expect(first.answer).toMatchObject({ status: "error", code: "verification_only", allowance: { remaining: 0 },
      telemetry: { providerCalls: 0 } });
    await expect(ask(env, cookie)).resolves.toMatchObject({ response: { status: 429 }, answer: { code: "global_daily_limit" } });
    await expect(ask({ ...env, AI_ENABLED: "true" }, cookie)).resolves.toMatchObject({ answer: { code: "ai_disabled" } });
    expect(await rows()).toHaveLength(1);
    expect(ai.run).not.toHaveBeenCalled();
  });

  it.each(["missing", "tampered", "expired", "duplicated"])("renews a %s public cookie without dispatching inference", async (kind) => {
    let cookie = await visitor();
    if (kind === "missing") cookie = "";
    if (kind === "tampered") cookie = cookie.replace(/=(.)/, (_, first: string) => "=" + (first === "a" ? "b" : "a"));
    if (kind === "expired") now += 7 * 86_400_000;
    if (kind === "duplicated") cookie += "; " + cookie;
    const ai = provider();
    const { answer, response } = await ask(environment(ai), cookie);
    expect(answer).toMatchObject({ status: "error", code: "visitor_required", telemetry: { providerCalls: 0 } });
    expect(response.headers.get("Set-Cookie")).toContain("; Secure;");
    expect(response.headers.get("Set-Cookie")).not.toBe(cookie);
    expect(verify).not.toHaveBeenCalled();
    expect(ai.run).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });

  it.each([
    ["missing token", { turnstileToken: undefined }, "challenge_required"],
    ["oversized token", { turnstileToken: "a".repeat(2049) }, "invalid_request"],
    ["missing request ID", { requestId: undefined }, "invalid_request"],
    ["invalid request ID", { requestId: "wrong" }, "invalid_request"],
    ["expired request ID", { requestId: `${baseTime - 86_400_000}.88888888-8888-4888-8888-888888888888` }, "invalid_request"],
    ["invalid question", { question: " " }, "invalid_request"],
  ] as const)("rejects %s before verification and quota", async (_, body, code) => {
    const ai = provider();
    const { answer } = await ask(environment(ai), await visitor(), body);
    expect(answer).toMatchObject({ status: "error", code, telemetry: { providerCalls: 0 } });
    expect(verify).not.toHaveBeenCalled();
    expect(ai.run).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });

  it.each([
    ["invalid token", () => Response.json({ success: false, "error-codes": ["invalid-input-response"] }), "challenge_required"],
    ["expired or redeemed token", () => Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] }), "challenge_required"],
    ["old timestamp", () => acceptedVerification({ challenge_ts: new Date(now - 300_000).toISOString() }), "challenge_required"],
    ["wrong hostname", () => acceptedVerification({ hostname: "other.example" }), "challenge_required"],
    ["wrong action", () => acceptedVerification({ action: "signup" }), "challenge_required"],
    ["HTTP failure", () => new Response(null, { status: 503 }), "admission_unavailable"],
    ["invalid secret", () => Response.json({ success: false, "error-codes": ["invalid-input-secret"] }), "admission_unavailable"],
    ["malformed success", () => Response.json({ success: true, hostname }), "admission_unavailable"],
    ["non-JSON response", () => new Response("Oops"), "admission_unavailable"],
  ] as const)("fails closed on %s from Siteverify", async (_, response, code) => {
    const ai = provider();
    verify.mockImplementationOnce(async () => response());
    const { answer } = await ask(environment(ai), await visitor());
    expect(answer).toMatchObject({ status: "error", code, telemetry: { providerCalls: 0 } });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(ai.run).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });

  it.each([302, 307, 308])("rejects a Siteverify HTTP %i without following it, reserving quota, or dispatching inference", async (status) => {
    const ai = provider();
    const token = "test-token-for-redirect";
    const destination = "https://redirect.example/verify";
    // A success-shaped body must not override a redirect status.
    verify.mockImplementationOnce(async () => new Response(acceptedVerification().body, {
      status, headers: { Location: destination, "Content-Type": "application/json" },
    }));
    const quotaBatch = vi.spyOn(local.db, "batch");
    const { answer, response } = await ask(environment(ai), await visitor(), { turnstileToken: token });
    expect(response.status).toBe(503);
    expect(response.headers.get("Location")).toBeNull();
    expect(answer).toMatchObject({ status: "error", code: "admission_unavailable", telemetry: { providerCalls: 0 } });
    expect(verify).toHaveBeenCalledExactlyOnceWith("https://challenges.cloudflare.com/turnstile/v0/siteverify",
      expect.objectContaining({ method: "POST", redirect: "manual",
        body: JSON.stringify({ secret: settings.TURNSTILE_SECRET_KEY, response: token }) }));
    expect(JSON.stringify(answer)).not.toContain(settings.TURNSTILE_SECRET_KEY);
    expect(JSON.stringify(answer)).not.toContain(token);
    expect(quotaBatch).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
    expect(ai.run).not.toHaveBeenCalled();
  });

  it("aborts a stalled Siteverify attempt without retrying verification or billing a turn", async () => {
    const ai = provider();
    verify.mockImplementationOnce(() => new Promise(() => {}));
    const { answer } = await ask(environment(ai), await visitor());
    expect(answer).toMatchObject({ status: "error", code: "admission_unavailable", telemetry: { providerCalls: 0 } });
    expect(verify.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(ai.run).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });
});

describe("durable concurrent quota and replay protection", () => {
  it("admits at most two concurrent questions in a minute and stops one visitor at four per UTC day", async () => {
    const ai = provider(...Array.from({ length: 4 }, () => toolReply(toolCall("get_financial_summary", { period: "2026" }))));
    const cookie = await visitor();
    const run = async () => {
      const env = environment(ai, { DB: concurrentDb(4) });
      return Promise.all(Array.from({ length: 4 }, () => ask(env, cookie)));
    };
    const first = await run();
    expect(first.map(({ response }) => response.status).sort()).toEqual([200, 200, 429, 429]);
    for (const { answer, response } of first.filter(({ response }) => response.status === 429)) {
      expect(answer).toMatchObject({ code: "visitor_rate_limit", telemetry: { providerCalls: 0 } });
      expect(response.headers.get("Retry-After")).toBe("20");
    }
    expect(await rows()).toHaveLength(2);
    now += 60_000;
    const second = await run();
    expect(second.map(({ response }) => response.status).sort()).toEqual([200, 200, 429, 429]);
    for (const { answer, response } of second.filter(({ response }) => response.status === 429)) {
      expect(answer).toMatchObject({ code: "visitor_daily_limit", allowance: { remaining: 0 }, telemetry: { providerCalls: 0 } });
      expect(response.headers.get("Retry-After")).toBe("43100");
    }
    expect(await rows()).toHaveLength(4);
    expect(ai.run).toHaveBeenCalledTimes(4);
  });

  it("holds the global cap at 25 under simultaneous requests from different visitors", async () => {
    await seed(23);
    const ai = provider(...Array.from({ length: 2 }, () => toolReply(toolCall("get_financial_summary", { period: "2026" }))));
    const env = environment(ai, { DB: concurrentDb(5) });
    const cookies = await Promise.all(Array.from({ length: 5 }, visitor));
    const responses = await Promise.all(cookies.map((cookie) => ask(env, cookie)));
    expect(responses.map(({ response }) => response.status).sort()).toEqual([200, 200, 429, 429, 429]);
    for (const { answer } of responses.filter(({ response }) => response.status === 429)) {
      expect(answer).toMatchObject({ code: "global_daily_limit", telemetry: { providerCalls: 0 } });
    }
    expect(await rows()).toHaveLength(25);
    expect(ai.run).toHaveBeenCalledTimes(2);
    const nextDay = Date.parse("2026-12-20T00:00:00Z");
    const start = nextDay - 86_400_000;
    const [globalPlan, visitorPlan] = await local.db.batch<{ detail: string }>([
      local.db.prepare("EXPLAIN QUERY PLAN SELECT count(*) FROM ask_admissions WHERE accepted_at >= ? AND accepted_at < ?")
        .bind(start, nextDay),
      local.db.prepare(`EXPLAIN QUERY PLAN SELECT count(*) FROM ask_admissions
        WHERE visitor_digest = ? AND accepted_at >= ? AND accepted_at < ?`).bind("0".repeat(64), start, nextDay),
    ]);
    expect(globalPlan.results[0].detail).toContain("ask_admissions_by_time");
    expect(visitorPlan.results[0].detail).toContain("ask_admissions_by_visitor_time");
  });

  it.each(["requestId", "turnstileToken"] as const)("deduplicates simultaneous submissions on %s", async (field) => {
    const ai = provider();
    const env = environment(ai, { DB: concurrentDb(4) });
    const match = field === "requestId" ? id() : crypto.randomUUID();
    const cookies = await Promise.all(Array.from({ length: 4 }, visitor));
    const outcomes = await Promise.all(cookies.map((cookie) => ask(env, cookie, { [field]: match })));
    expect(outcomes.filter(({ response }) => response.ok)).toHaveLength(1);
    for (const { answer, response } of outcomes.filter(({ response }) => !response.ok)) {
      expect(response.status).toBe(field === "requestId" ? 409 : 403);
      expect(answer).toMatchObject({ code: field === "requestId" ? "duplicate_request" : "challenge_required", telemetry: { providerCalls: 0 } });
    }
    expect(verify).toHaveBeenCalledTimes(4);
    expect(ai.run).toHaveBeenCalledTimes(1);
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0].challenge_digest).toMatch(/^[0-9a-f]{64}$/);
    if (field === "turnstileToken") expect(JSON.stringify(await rows())).not.toContain(match);
  });

  it("opens a new UTC quota window while keeping both replay keys across midnight", async () => {
    now = Date.parse("2026-12-19T23:59:59Z");
    const ai = provider(...Array.from({ length: 2 }, () => toolReply(toolCall("get_financial_summary", { period: "2026" }))));
    const env = environment(ai, { AI_GLOBAL_DAILY_LIMIT: "1" });
    const cookie = await visitor();
    const requestId = id();
    const turnstileToken = crypto.randomUUID();
    const first = await ask(env, cookie, { requestId, turnstileToken });
    expect(first.answer).toMatchObject({ status: "answered", allowance: { remaining: 0, resetAt: "2026-12-20T00:00:00.000Z" } });
    const exhausted = await ask(env, cookie);
    expect(exhausted.response.headers.get("Retry-After")).toBe("1");
    now += 1000;
    await expect(ask(env, cookie, { requestId })).resolves.toMatchObject({ answer: { code: "duplicate_request" } });
    await expect(ask(env, cookie, { turnstileToken })).resolves.toMatchObject({ answer: { code: "challenge_required" } });
    await expect(ask(env, cookie)).resolves.toMatchObject({ answer: { status: "answered", allowance: { resetAt: "2026-12-21T00:00:00.000Z" } } });
    expect(await rows()).toHaveLength(2);
    expect(ai.run).toHaveBeenCalledTimes(2);
  });

  it("cleans old admissions in bounded batches and rejects IDs outside their validity window", async () => {
    now -= 3 * 86_400_000;
    const requestId = id();
    await seed(27);
    now = baseTime;
    const env = environment();
    const cookie = await visitor();
    await expect(ask(env, cookie, { requestId })).resolves.toMatchObject({ answer: { code: "invalid_request" } });
    expect(await rows()).toHaveLength(27);
    await expect(ask(env, cookie)).resolves.toMatchObject({ answer: { status: "answered" } });
    expect(await rows()).toHaveLength(3);
  });

  it("fails closed and rolls the reservation back if a D1 batch statement fails", async () => {
    const db = { prepare: local.db.prepare, batch: (statements: D1PreparedStatement[]) =>
      local.db.batch([...statements, local.db.prepare("SELECT * FROM missing_table")]) } as D1Database;
    const ai = provider();
    const { answer } = await ask(environment(ai, { DB: db }), await visitor());
    expect(answer).toMatchObject({ status: "error", code: "admission_unavailable", telemetry: { providerCalls: 0 } });
    expect(await rows()).toEqual([]);
    expect(ai.run).not.toHaveBeenCalled();
  });

  it("fails closed on an ambiguous D1 outcome and never dispatches a repeated reservation", async () => {
    const db = { prepare: local.db.prepare, batch: async (statements: D1PreparedStatement[]) => {
      await local.db.batch(statements);
      throw new Error("simulated lost commit acknowledgement");
    } } as unknown as D1Database;
    const requestId = id();
    const ai = provider();
    const cookie = await visitor();
    await expect(ask(environment(ai, { DB: db }), cookie, { requestId })).resolves.toMatchObject({ answer: { code: "admission_unavailable" } });
    await expect(ask(environment(ai), cookie, { requestId })).resolves.toMatchObject({ answer: { code: "duplicate_request" } });
    expect(await rows()).toHaveLength(1);
    expect(ai.run).not.toHaveBeenCalled();
  });

  it.each(["provider_failure", "timeout"])("counts a provider %s once with no refund or retry", async (code) => {
    const ai = provider(new Error("provider outage"));
    if (code === "timeout") ai.run.mockImplementationOnce(() => new Promise(() => {}));
    const env = environment(ai, { AI_VISITOR_DAILY_LIMIT: "1" });
    const cookie = await visitor();
    const { answer } = await ask(env, cookie);
    expect(answer).toMatchObject({ status: "error", code, allowance: { remaining: 0 }, telemetry: { providerCalls: 1, requests: [expect.anything()] } });
    expect(answer.telemetry.requests[0].usage).toBeUndefined();
    await expect(ask(env, cookie)).resolves.toMatchObject({ answer: { code: "visitor_daily_limit" } });
    expect(ai.run).toHaveBeenCalledTimes(1);
    expect(await rows()).toHaveLength(1);
  });
});

it("keeps signed public follow-ups, early completion and accounting on real D1", async () => {
  const summary = toolReply(toolCall("get_financial_summary", { period: "2026" }));
  const drivers = toolReply(toolCall("analyze_profit_drivers", { period: "2026", comparison: "year-over-year" }));
  const ai = provider(summary, drivers);
  const env = environment(ai);
  const cookie = await visitor();
  const first = (await ask(env, cookie)).answer;
  if (first.status !== "answered") throw new Error("Missing annual answer");
  const second = (await ask(env, cookie, {
    question: "How did operating profit change versus the same period a year earlier? Show the financial drivers in a table.",
    contextToken: first.contextToken,
  })).answer;
  if (second.status !== "answered") throw new Error("Missing comparison answer");
  now += 60_000;
  const monthly = (await ask(env, cookie, {
    question: "Show me the monthly operating margins for the target period.", contextToken: second.contextToken,
  })).answer;
  expect(first.telemetry).toMatchObject({ providerCalls: 1, diagnostics: { completion: "early" } });
  expect(second.telemetry).toMatchObject({ providerCalls: 1, diagnostics: { completion: "early" } });
  expect(monthly).toMatchObject({ status: "answered", allowance: { remaining: 1 },
    tools: [{ args: { period: "2026" } }], telemetry: { providerCalls: 0, diagnostics: { completion: "direct" } } });
  expect(ai.run).toHaveBeenCalledTimes(2);
  expect(await rows()).toHaveLength(3);
  const [url, options] = verify.mock.calls[0];
  expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
  expect(options).toMatchObject({ method: "POST", redirect: "manual" });
  const verified = JSON.parse(String(options?.body));
  expect(verified.secret).toBe(settings.TURNSTILE_SECRET_KEY);
  expect(JSON.stringify(ai.run.mock.calls)).not.toContain(verified.response);
  expect(JSON.stringify(ai.run.mock.calls)).not.toContain(settings.TURNSTILE_SECRET_KEY);
});
