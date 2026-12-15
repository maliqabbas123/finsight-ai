import assert from "node:assert/strict";
import { test } from "node:test";
import { scoreScenario } from "./evaluate.ts";
import { prepareTool } from "./finance.ts";

const ranking = prepareTool("get_customer_revenue", '{"year":2025,"month":1,"limit":1}');
const toolCall = { name: "get_customer_revenue", args: ranking.args, executed: true, result: ranking.run() };

test("the follow-up accepts the recorded two-field answer and equivalent formats", () => {
  for (const answer of [
    "- Top customer: Alder Labs\n- Revenue: $6,200",
    "- **Top customer:** **Alder Labs**\r\n- **Revenue:** USD 6200.00",
    "Revenue: 6,200 USD\n\nTop customer: Alder Labs",
    "Alder Labs was the top customer with $6,200 in revenue.",
    "The top customer was Alder Labs, generating USD 6,200 in revenue.",
    "Alder Labs — $6,200",
    "Alder Labs ($6,200 in revenue).",
  ]) {
    const checks = scoreScenario("follow-up", { answer, toolCalls: [toolCall] });
    assert.equal(checks.answerContent, true, answer);
    assert.equal(checks.numericalAccuracy, true, answer);
    assert.equal(checks.pass, true, answer);
  }
});

test("the follow-up rejects wrong or disconnected customer and revenue claims", () => {
  for (const answer of [
    "- Top customer: Beacon Works\n- Revenue: $6,200",
    "- Top customer: Alder Labs LLC\n- Revenue: $6,200",
    "- Top customer: Alder Labs\n- Beacon Works revenue: $6,200",
    "- Top customer: Alder Labs\n- Operating expenses: $6,200",
    "Alder Labs was not the top customer, with $6,200 in revenue.",
    "- Top customer: Alder Labs\n- Revenue: EUR 6,200",
  ]) {
    const checks = scoreScenario("follow-up", { answer, toolCalls: [toolCall] });
    assert.equal(checks.numericalAccuracy, true, answer);
    assert.equal(checks.answerContent, false, answer);
    assert.equal(checks.pass, false, answer);
  }

  for (const answer of [
    "- Top customer: Alder Labs\n- Revenue: $6,250",
    "- Top customer: Alder Labs\n- Revenue: -$6,200",
    "- Top customer: Alder Labs\n- Revenue: $6,200\n- Cash balance: $5,000",
    "Top customer: Alder Labs",
  ]) {
    const checks = scoreScenario("follow-up", { answer, toolCalls: [toolCall] });
    assert.equal(checks.numericalAccuracy, false, answer);
    assert.equal(checks.pass, false, answer);
  }
});

test("a correct answer still needs a grounded tool result from the prior period", () => {
  const answer = "- Top customer: Alder Labs\n- Revenue: $6,200";
  const wrongPeriod = scoreScenario("follow-up", {
    answer, toolCalls: [{ ...toolCall, args: { ...toolCall.args, month: 2 } }],
  });
  assert.equal(wrongPeriod.answerContent, true);
  assert.equal(wrongPeriod.contextRetention, false);
  assert.equal(wrongPeriod.pass, false);

  const wrongResult = scoreScenario("follow-up", {
    answer,
    toolCalls: [{ ...toolCall, result: {
      available: true, currency: "USD", period: "2025-01", customers: [{ customer: "Alder Labs", revenue: 6_250 }],
    } }],
  });
  assert.equal(wrongResult.toolResults, false);
  assert.equal(wrongResult.pass, false);
});
