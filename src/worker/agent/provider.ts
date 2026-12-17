import { askLimits } from "../../shared/assistant";
import type { InferenceUsage } from "../../shared/assistant";
import { AskFailure, utf8Bytes } from "./limits";
import type { Deadline } from "./limits";
import { toolDefinitions } from "./tools";

export const glmModel = "@cf/zai-org/glm-4.7-flash";
type GlmInput = Base_Ai_Cf_Zai_Org_Glm_4_7_Flash["inputs"];
export type WorkersAiBinding = {
  run(model: typeof glmModel, input: GlmInput, options: AiOptions & { rejectIfBusy: true }): Promise<unknown>;
};
type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type Message = { role: "system" | "user"; content: string }
  | { role: "assistant"; content: null; tool_calls: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
type Parsed = { type: "tools"; calls: ToolCall[] } | { type: "final"; content: string } | { type: "truncated" };

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

function usageOf(value: unknown): InferenceUsage | undefined {
  const usage = record(value);
  if (!usage) return undefined;
  const result: InferenceUsage = {};
  for (const [input, output] of [
    ["prompt_tokens", "promptTokens"], ["completion_tokens", "completionTokens"], ["total_tokens", "totalTokens"], ["neurons", "neurons"],
  ] as const) {
    const count = usage[input];
    if (typeof count === "number" && Number.isFinite(count) && count >= 0 && (input === "neurons" || Number.isSafeInteger(count))) {
      result[output] = count;
    }
  }
  return Object.keys(result).length ? result : undefined;
}

function providerFailure(raw: unknown) {
  const body = record(raw);
  const nested = record(body?.error) ?? (Array.isArray(body?.errors) ? record(body.errors[0]) : undefined);
  const code = String(nested?.code ?? body?.code ?? "");
  const status = nested?.status ?? body?.status;
  const message = nested?.message ?? body?.message;
  const hasCode = (expected: string) => code === expected ||
    (typeof message === "string" && new RegExp(`\\b${expected}\\b`).test(message.slice(0, 256)));
  if (hasCode("3040")) return new AskFailure("provider_failure");
  if (hasCode("3036") || status === 429) return new AskFailure("provider_quota");
  if (hasCode("3007") || hasCode("3008") || status === 408 || status === 504) return new AskFailure("timeout");
  return new AskFailure("provider_failure");
}

function parseCall(value: unknown): ToolCall {
  const call = record(value);
  const fn = record(call?.function);
  if (typeof call?.id !== "string" || !/^[A-Za-z0-9_:-]{1,128}$/.test(call.id) || call.type !== "function" ||
      typeof fn?.name !== "string" || !/^[a-z_]{1,64}$/.test(fn.name) || typeof fn.arguments !== "string") {
    throw new AskFailure("provider_malformed");
  }
  return { id: call.id, type: "function", function: { name: fn.name, arguments: fn.arguments } };
}

function parseReply(value: unknown): Parsed {
  const body = record(value);
  if (body?.success === false || body?.error != null) throw providerFailure(body);
  if (!Array.isArray(body?.choices) || body.choices.length !== 1) throw new AskFailure("provider_malformed");
  const choice = record(body.choices[0]);
  const assistant = record(choice?.message);
  if (assistant?.role !== "assistant") throw new AskFailure("provider_malformed");
  if (choice?.finish_reason === "length") return { type: "truncated" };
  const calls = assistant.tool_calls;
  if (calls != null && !Array.isArray(calls)) throw new AskFailure("provider_malformed");
  if (Array.isArray(calls) && calls.length) {
    if (calls.length > askLimits.toolExecutions) throw new AskFailure("turn_limit");
    if (choice?.finish_reason !== "tool_calls" && choice?.finish_reason !== "stop") throw new AskFailure("provider_malformed");
    return { type: "tools", calls: calls.map(parseCall) };
  }
  const content = assistant.content;
  if (choice?.finish_reason !== "stop" || typeof content !== "string" || !content.trim()) throw new AskFailure("provider_malformed");
  if (utf8Bytes(content) > askLimits.outputBytes) return { type: "truncated" };
  return { type: "final", content };
}

export function createProvider(binding: WorkersAiBinding, clock: Deadline) {
  const requests: Array<{ elapsedMs: number; usage?: InferenceUsage }> = [];
  return {
    requests,
    async complete(messages: Message[], allowTools: boolean): Promise<Parsed> {
      if (requests.length >= askLimits.providerCalls) throw new AskFailure("turn_limit");
      const payload: GlmInput = {
        messages: [...messages],
        ...(allowTools ? { tools: toolDefinitions, tool_choice: "auto", parallel_tool_calls: true } : {}),
        stream: false, n: 1, temperature: 0, max_completion_tokens: askLimits.completionTokens,
        chat_template_kwargs: { enable_thinking: false },
      };
      if (utf8Bytes(JSON.stringify(payload)) > askLimits.payloadBytes) throw new AskFailure("input_limit");
      let attempt: (typeof requests)[number] | undefined;
      const started = performance.now();
      try {
        const response = await clock.run((signal) => {
          attempt = { elapsedMs: 0 };
          requests.push(attempt);
          return binding.run(glmModel, payload, { rejectIfBusy: true, signal });
        }, askLimits.providerMs);
        if (attempt) attempt.usage = usageOf(record(response)?.usage);
        return parseReply(response);
      } catch (error) {
        if (error instanceof AskFailure) throw error;
        throw providerFailure(error);
      } finally {
        if (attempt) attempt.elapsedMs = Math.round(performance.now() - started);
      }
    },
  };
}
