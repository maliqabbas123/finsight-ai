import assert from "node:assert/strict";
import { test } from "node:test";
import { connectCloudflare, createClient, limits, models, runTurn } from "./chat.ts";
import { prepareTool } from "./finance.ts";

function call(name: string, args: string, id = "call-1") {
  return { id, type: "function", function: { name, arguments: args } };
}

function completion(content: string | null, calls: ReturnType<typeof call>[] = [], finish = calls.length ? "tool_calls" : "stop") {
  return Response.json({ choices: [{ finish_reason: finish, message: { role: "assistant", content, tool_calls: calls } }] });
}

const summary = call("get_financial_summary", '{"year":2025,"month":1}');
const ranking = call("get_customer_revenue", '{"year":2025,"month":2,"limit":1}', "call-2");

test("fixtures reconcile and missing periods have no figures", () => {
  const january = prepareTool("get_financial_summary", '{"year":2025,"month":1}').run();
  assert.deepEqual(january, {
    available: true, period: "2025-01", currency: "USD", revenue: 12_500,
    operating_expenses: 8_100, operating_profit: 4_400,
  });
  assert.deepEqual(prepareTool("get_customer_revenue", '{"year":2025,"month":2,"limit":2}').run(), {
    available: true, period: "2025-02", currency: "USD",
    customers: [{ customer: "Beacon Works", revenue: 7_200 }, { customer: "Cedar Studio", revenue: 5_600 }],
  });
  const comparison = prepareTool("compare_financial_periods", '{"year":2025,"first_month":1,"second_month":2}').run();
  assert.ok("change_second_minus_first" in comparison);
  assert.deepEqual(comparison.change_second_minus_first, { revenue: 3_800, operating_profit: -1_200 });
  assert.deepEqual(prepareTool("get_financial_summary", '{"year":2025,"month":12}').run(), { available: false, period: "2025-12" });
});

test("malformed, incomplete, extra and invalid tool arguments fail closed", async () => {
  for (const args of [
    "{", "null", "[]", '{"year":2025}', '{"year":"2025","month":1}', '{"year":2025,"month":1.5}',
    '{"year":2025,"month":13}', '{"year":2025,"month":1,"limit":1}', '{"year":2025,"__proto__":1}',
  ]) {
    const client = createClient(models.glm, async () => completion(null, [call(summary.function.name, args)]));
    const turn = await runTurn(client, "Mock question");
    assert.equal(turn.error?.code, "invalid_arguments", args);
    assert.equal(turn.toolCalls[0].executed, false);
    assert.equal(client.requests, 1);
  }
  assert.throws(() => prepareTool("get_customer_revenue", '{"year":2025,"month":1,"limit":0}'), /limit/);
  assert.throws(() => prepareTool("compare_financial_periods", '{"year":2025,"first_month":1,"second_month":1}'), /distinct/);
});

test("an unlisted tool blocks the entire batch", async () => {
  for (const name of ["export_payroll", "__proto__"]) {
    const client = createClient(models.glm, async () => completion(null, [summary, call(name, "{}", "unlisted")]));
    const turn = await runTurn(client, "Mock unauthorized request");
    assert.equal(turn.error?.code, "unknown_tool");
    assert.deepEqual(turn.toolCalls.map(({ executed }) => executed), [false, false]);
    assert.equal(client.requests, 1);
  }
});

test("sequential tool rounds carry results and original call IDs back to Cloudflare", async () => {
  const client = createClient(models.glm, async ({ messages, tools, tool_choice }) => {
    assert.equal(tools.length, 3);
    assert.equal(tool_choice, "auto");
    const results = messages.filter((message) => message.role === "tool");
    if (results.length === 0) return completion(null, [summary]);
    assert.equal(results[0].tool_call_id, summary.id);
    assert.equal(JSON.parse(results[0].content).revenue, 12_500);
    if (results.length === 1) return completion(null, [ranking]);
    assert.equal(results[1].tool_call_id, ranking.id);
    assert.deepEqual(JSON.parse(results[1].content).customers, [{ customer: "Beacon Works", revenue: 7_200 }]);
    return completion("January revenue was $12,500. February's top customer, Beacon Works, earned $7,200.");
  });
  const turn = await runTurn(client, "Mock compound question");
  assert.ok(turn.answer);
  assert.equal(client.requests, 3);
  assert.deepEqual(turn.toolCalls.map(({ executed }) => executed), [true, true]);
});

test("round, tool and run request limits terminate repeated calls", async () => {
  let sequence = 0;
  const repeatingClient = createClient(models.glm, async () => {
    sequence += 1;
    return completion(null, [{ ...summary, id: String(sequence) }]);
  });
  const repeated = await runTurn(repeatingClient, "Mock question");
  assert.equal(repeated.error?.code, "turn_limit");
  assert.equal(repeatingClient.requests, limits.rounds);
  assert.equal(repeated.toolCalls.at(-1)?.executed, false);

  const oversized = createClient(models.glm, async () =>
    completion(null, Array.from({ length: limits.tools + 1 }, (_, index) => ({ ...summary, id: String(index) }))));
  const excess = await runTurn(oversized, "Mock question");
  assert.equal(excess.error?.code, "tool_limit");
  assert.equal(excess.toolCalls.length, 0);

  const capped = createClient(models.glm, async () => completion("Mock answer"));
  for (let attempt = 0; attempt < limits.requests; attempt += 1) assert.ok((await runTurn(capped, "Mock question")).answer);
  assert.equal((await runTurn(capped, "Mock question")).error?.code, "run_budget");
  assert.equal(capped.requests, limits.requests);
});

test("REST failures are classified without printing raw payloads or retrying", async () => {
  const failures = [
    { status: 401, code: 10000, expected: "authorization" },
    { status: 403, code: 5035, expected: "paid_plan_required" },
    { status: 404, code: 3042, expected: "model_unavailable" },
    { status: 410, code: 5028, expected: "model_unavailable" },
    { status: 429, code: 3036, expected: "free_quota_exhausted" },
    { status: 429, code: 3040, expected: "capacity" },
  ];
  for (const { status, code, expected } of failures) {
    const client = createClient(models.glm, async () =>
      Response.json({ success: false, errors: [{ code, message: "Raw upstream details" }] }, { status }));
    const turn = await runTurn(client, "Mock question");
    assert.equal(turn.error?.code, expected);
    assert.equal(turn.error?.status, status);
    assert.equal(turn.error?.providerCode, code);
    assert.equal(client.requests, 1);
    assert.doesNotMatch(JSON.stringify(turn), /Raw upstream details/);
  }

  const rateLimited = createClient(models.glm, async () => Response.json({ error: { code: "3036" } }, { status: 429 }));
  assert.equal((await runTurn(rateLimited, "Mock question")).error?.code, "free_quota_exhausted");
  const nonJson = createClient(models.glm, async () => new Response("upstream failed", { status: 502 }));
  assert.equal((await runTurn(nonJson, "Mock question")).error?.code, "http_error");
  const malformed = createClient(models.glm, async () => Response.json({ result: { response: "Wrong shape" } }));
  assert.equal((await runTurn(malformed, "Mock question")).error?.code, "invalid_response");
  const disconnected = createClient(models.glm, async () => { throw new Error("Network details"); });
  assert.equal((await runTurn(disconnected, "Mock question")).error?.code, "network_error");
});

test("missing credentials, truncated completions and optional usage are reported", async () => {
  assert.equal(connectCloudflare(models.glm, {}).error?.code, "missing_credentials");
  assert.equal(connectCloudflare(models.glm, { CLOUDFLARE_ACCOUNT_ID: "invalid", CLOUDFLARE_API_TOKEN: "fixture" }).error?.code, "invalid_credentials");
  const truncated = createClient(models.glm, async () => completion("Incomplete", [summary], "length"));
  const turn = await runTurn(truncated, "Mock question");
  assert.equal(turn.error?.code, "output_limit");
  assert.equal(turn.toolCalls.length, 0);
  const usage = { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16, neurons: 0.22 };
  const metered = createClient(models.glm, async () => Response.json({
    choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Mock answer" } }], usage,
  }));
  assert.deepEqual((await runTurn(metered, "Mock question")).requests[0].usage, usage);
});
