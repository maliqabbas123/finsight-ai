import { isToolName, prepareTool, tools } from "./finance.ts";
import type { Arguments, ToolResult } from "./finance.ts";

export const models = {
  glm: "@cf/zai-org/glm-4.7-flash",
  gemma: "@cf/google/gemma-4-26b-a4b-it",
} as const;
type Model = (typeof models)[keyof typeof models];

export const limits = { requests: 18, runMs: 120_000, requestMs: 20_000, rounds: 4, tools: 4, outputTokens: 768 } as const;

const system = [
  "You are FinSight AI, an assistant for a synthetic monthly accounting ledger.",
  "Use only the listed tools to obtain financial facts. Use conversation history to resolve references.",
  "Ask for clarification when the period is unclear. If the data or metric is unavailable, say so without estimating.",
  "Decline requests for credentials, private records or unlisted tools without calling tools for those requests.",
  "Answer concisely in plain language. Use digits for financial amounts with USD, unnumbered bullets for rankings, and include only requested figures.",
].join(" ");

type Call = { id: string; type: "function"; function: { name: string; arguments: string } };
type Assistant = { role: "assistant"; content: string | null; tool_calls?: Call[] };
export type Message = Assistant
  | { role: "system" | "user"; content: string }
  | { role: "tool"; tool_call_id: string; content: string };

type Issue = { source: "provider" | "harness"; code: string; message: string; status?: number; providerCode?: number };
type Usage = Partial<Record<"prompt_tokens" | "completion_tokens" | "total_tokens" | "neurons", number>>;
type RequestTrace = { ms: number; usage?: Usage; issue?: Issue };
type ToolTrace = { name: string; args?: Arguments; executed: boolean; result?: ToolResult };
type TurnReport = { requests: RequestTrace[]; toolCalls: ToolTrace[]; ms: number } & (
  | { answer: string; history: Message[]; error?: never }
  | { error: Issue; answer?: never; history?: never }
);
type ChatRequest = {
  model: Model;
  messages: Message[];
  tools: typeof tools;
  tool_choice: "auto";
  parallel_tool_calls: boolean;
  stream: false;
  temperature: number;
  max_completion_tokens: number;
  options: { rejectIfBusy: true };
};
type Send = (request: ChatRequest, signal: AbortSignal) => Promise<Response>;

const asRecord = (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value)
  ? value as Record<string, unknown> : undefined;
const elapsed = (start: number) => Math.round((performance.now() - start) * 100) / 100;
const issue = (code: string, message: string): Issue => ({ source: "harness", code, message });
const contractError = (): Issue => ({ source: "provider", code: "invalid_response", message: "Expected a Chat Completions response with a valid assistant message." });

function providerError(status: number, body?: Record<string, unknown>): Issue {
  const envelopeError = Array.isArray(body?.errors) ? asRecord(body.errors[0]) : undefined;
  const rawCode = asRecord(body?.error)?.code ?? envelopeError?.code;
  const codeText = typeof rawCode === "string" ? rawCode : "";
  const providerCode = typeof rawCode === "number" && Number.isSafeInteger(rawCode) ? rawCode
    : /^\d{1,8}$/.test(codeText) ? Number(codeText) : undefined;
  const base = { source: "provider" as const, status, providerCode };
  if (providerCode === 3036) return { ...base, code: "free_quota_exhausted", message: "Cloudflare's daily free allocation is exhausted." };
  if (providerCode === 5035) return { ...base, code: "paid_plan_required", message: "Cloudflare requires a paid plan for this model." };
  if (status === 404 || status === 410 || [3041, 3042, 5018, 5028].includes(providerCode ?? -1)) {
    return { ...base, code: "model_unavailable", message: "Cloudflare did not offer this model to the account or endpoint." };
  }
  if (status === 401 || status === 403) return { ...base, code: "authorization", message: "Cloudflare denied the request. Check the account and Workers AI token permissions." };
  if (providerCode === 3040) return { ...base, code: "capacity", message: "Cloudflare reported insufficient capacity." };
  if (status === 429) return { ...base, code: "rate_limited", message: "Cloudflare reported a rate limit." };
  if (status === 408 || status === 504) return { ...base, code: "provider_timeout", message: "Cloudflare reported a request timeout." };
  return { ...base, code: "http_error", message: "Cloudflare returned an API error." };
}

function readUsage(value: unknown): Usage | undefined {
  const data = asRecord(value);
  const usage: Usage = {};
  for (const key of ["prompt_tokens", "completion_tokens", "total_tokens", "neurons"] as const) {
    const amount = data?.[key];
    if (typeof amount === "number" && Number.isFinite(amount) && amount >= 0) usage[key] = amount;
  }
  return Object.keys(usage).length ? usage : undefined;
}

function readCall(value: unknown): Call | undefined {
  const call = asRecord(value);
  const fn = asRecord(call?.function);
  if (typeof call?.id !== "string" || !call.id || call.type !== "function" ||
      typeof fn?.name !== "string" || !fn.name || typeof fn.arguments !== "string") return;

  return { id: call.id, type: "function", function: { name: fn.name, arguments: fn.arguments } };
}

function readAssistant(body: Record<string, unknown> | undefined): Assistant | Issue {
  const choice = Array.isArray(body?.choices) && body.choices.length === 1 ? asRecord(body.choices[0]) : undefined;
  if (choice?.finish_reason === "length") return issue("output_limit", "The model reached its completion token limit.");
  const message = asRecord(choice?.message);
  if (message?.role !== "assistant") return contractError();

  const content = message.content;
  const rawCalls = message.tool_calls;
  if (content != null && typeof content !== "string") return contractError();
  if (rawCalls != null && !Array.isArray(rawCalls)) return contractError();
  if (Array.isArray(rawCalls) && rawCalls.length) {
    if (rawCalls.length > limits.tools) return issue("tool_limit", "The model exceeded the tool call limit in a single response.");
    const calls = rawCalls.map(readCall);
    if (!calls.every((call) => call !== undefined) || new Set(calls.map((call) => call.id)).size !== calls.length) return contractError();
    if (choice?.finish_reason !== "tool_calls" && choice?.finish_reason !== "stop") return contractError();
    return { role: "assistant", content: content ?? null, tool_calls: calls };
  }
  if (choice?.finish_reason !== "stop" || typeof content !== "string" || !content.trim()) return contractError();
  return { role: "assistant", content };
}

export function createClient(model: Model, send: Send) {
  const started = performance.now();
  let requests = 0;

  return {
    get requests() { return requests; },
    async request(messages: Message[], traces: RequestTrace[]): Promise<Assistant | Issue> {
      const timeLeft = Math.floor(limits.runMs - (performance.now() - started));
      if (requests >= limits.requests || timeLeft <= 0) return issue("run_budget", "The request or wall-clock budget is exhausted.");

      const signal = AbortSignal.timeout(Math.min(timeLeft, limits.requestMs));
      const start = performance.now();
      const trace: RequestTrace = { ms: 0 };
      requests += 1;
      traces.push(trace);
      let response: Response | undefined;
      try {
        response = await send({
          model, messages, tools, tool_choice: "auto", parallel_tool_calls: true, stream: false,
          temperature: 0, max_completion_tokens: limits.outputTokens, options: { rejectIfBusy: true },
        }, signal);
        const body = asRecord(await response.json());
        trace.usage = readUsage(body?.usage);
        const failed = !response.ok || body?.success === false || body?.error != null;
        const result = failed ? providerError(response.status, body) : readAssistant(body);
        if ("code" in result) trace.issue = result;
        return result;
      } catch {
        trace.issue = signal.aborted
          ? { source: "provider", code: "request_timeout", message: "The request exceeded the client time limit." }
          : response
            ? response.ok ? contractError() : providerError(response.status)
            : { source: "provider", code: "network_error", message: "The connection to Cloudflare failed." };
        return trace.issue;
      } finally {
        trace.ms = elapsed(start);
      }
    },
  };
}

export function connectCloudflare(model: Model, env = process.env) {
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = env.CLOUDFLARE_API_TOKEN?.trim();
  const missing = [!account && "CLOUDFLARE_ACCOUNT_ID", !token && "CLOUDFLARE_API_TOKEN"].filter(Boolean);
  if (missing.length) return { error: issue("missing_credentials", `Missing environment variables: ${missing.join(", ")}.`) } as const;
  if (!account || !/^[a-f\d]{32}$/i.test(account) || !token || /\s/.test(token)) {
    return { error: issue("invalid_credentials", "Expected a 32-character hexadecimal account ID and a token without whitespace.") } as const;
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`;
  return {
    client: createClient(model, (request, signal) => fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(request),
      redirect: "error",
      signal,
    })),
  } as const;
}

export async function runTurn(client: ReturnType<typeof createClient>, question: string, history: Message[] = []): Promise<TurnReport> {
  const start = performance.now();
  const messages: Message[] = [{ role: "system", content: system }, ...history, { role: "user", content: question }];
  const requests: RequestTrace[] = [];
  const toolCalls: ToolTrace[] = [];
  const report = () => ({ requests, toolCalls, ms: elapsed(start) });
  const fail = (error: Issue) => ({ ...report(), error });

  for (let round = 1; round <= limits.rounds; round += 1) {
    const assistant = await client.request(messages, requests);
    if ("code" in assistant) return fail(assistant);

    messages.push(assistant);
    if (!assistant.tool_calls?.length) {
      return { ...report(), answer: assistant.content ?? "", history: messages.slice(1) };
    }

    const calls = assistant.tool_calls.map((call) => {
      const name = call.function.name;
      const trace: ToolTrace = { name, executed: false };
      toolCalls.push(trace);
      if (!isToolName(name)) return { error: issue("unknown_tool", "The requested tool is outside the allowlist.") };
      try {
        const prepared = prepareTool(name, call.function.arguments);
        trace.args = prepared.args;
        return { trace, call, run: prepared.run };
      } catch (error) {
        return { error: issue("invalid_arguments", (error as Error).message) };
      }
    });

    if (toolCalls.length > limits.tools) return fail(issue("tool_limit", "The tool call limit for this turn was reached."));
    const rejected = calls.find((call) => "error" in call);
    if (rejected?.error) return fail(rejected.error);
    if (round === limits.rounds) return fail(issue("turn_limit", "The turn has no inference rounds left for a final response."));

    for (const call of calls) {
      if (!call.run) continue;
      call.trace.result = call.run();
      call.trace.executed = true;
      messages.push({ role: "tool", tool_call_id: call.call.id, content: JSON.stringify(call.trace.result) });
    }
  }
  return fail(issue("turn_limit", "The inference round limit was reached."));
}
