import type { AskAccess, AskDiagnostics, AskError, AskErrorCode, AskTelemetry } from "../../shared/assistant";
import { DatasetUnavailableError, openAnalytics } from "../analytics";
import { AnalyticsInputError } from "../analytics/periods";
import { validateAnswer } from "./answer";
import { openConversation } from "./context";
import { AskFailure, deadline } from "./limits";
import { createProvider } from "./provider";
import type { WorkersAiBinding } from "./provider";
import { readAskRequest } from "./request";
import { runTurn } from "./turn";

export type AskEnvironment = {
  DB: D1Database; AI?: WorkersAiBinding; AI_ENABLED?: string;
  FINSIGHT_ACCEPTANCE_KEY?: string; FINSIGHT_CONTEXT_KEY?: string;
};

// M5 supplies server-side Siteverify and an atomic D1 quota reservation here.
// The local-only M3 gate remains independent of this hook.
export type AskAdmission = (input: {
  request: Request; turnstileToken?: string; signal: AbortSignal;
}) => Promise<{ allowed: true } | { allowed: false; code: "challenge_required" | "usage_limit" | "admission_unavailable"; retryAfter?: number }>;

const errors: Record<AskErrorCode, [number, string]> = {
  invalid_request: [400, "Check the question and conversation fields."],
  method_not_allowed: [405, "Use POST for Ask FinSight."],
  ai_disabled: [503, "Ask FinSight is disabled in this environment."],
  forbidden: [403, "Ask FinSight requires an authorized local evaluation session."],
  challenge_required: [403, "Complete the verification challenge before asking a question."],
  admission_unavailable: [503, "Request verification is temporarily unavailable."],
  usage_limit: [429, "The Ask FinSight usage limit has been reached."],
  provider_quota: [429, "The inference provider's usage limit has been reached."],
  dataset_unavailable: [503, "The financial dataset is temporarily unavailable."],
  timeout: [504, "The analysis timed out."],
  provider_failure: [502, "The inference provider could not complete the request."],
  provider_malformed: [502, "The inference provider returned an unexpected response."],
  provider_truncated: [502, "The inference provider reached its output limit."],
  tool_rejected: [502, "The assistant requested an invalid financial tool or scope."],
  analysis_failed: [500, "The financial analysis could not be completed."],
  turn_limit: [422, "The question exceeded the analysis limit. Ask a narrower question."],
  input_limit: [413, "The question or conversation exceeds the request limit."],
  invalid_synthesis: [502, "The answer did not contain valid references to verified financial data."],
};

const headers = { "Cache-Control": "no-store" };
const secretConfigured = (key: string | undefined): key is string =>
  typeof key === "string" && /^[!-~]{32,256}$/.test(key);

function sameSecret(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= received.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

export function askAccess(request: Request, env: AskEnvironment):
  { status: "available"; ai: WorkersAiBinding; contextKey: string } | { status: Exclude<AskAccess, "available"> } {
  const { AI, AI_ENABLED, FINSIGHT_ACCEPTANCE_KEY: operator, FINSIGHT_CONTEXT_KEY: contextKey } = env;
  if (AI_ENABLED !== "true" || !AI || !secretConfigured(operator) || !secretConfigured(contextKey) || operator === contextKey) {
    return { status: "ai_disabled" };
  }
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || (origin !== null && origin !== url.origin) ||
      request.headers.get("Sec-Fetch-Site") === "cross-site" ||
      !sameSecret(request.headers.get("Authorization") ?? "", `Bearer ${operator}`)) return { status: "forbidden" };
  return { status: "available", ai: AI, contextKey };
}

export async function handleAsk(request: Request, env: AskEnvironment, admit?: AskAdmission) {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const clock = deadline();
  let provider: ReturnType<typeof createProvider> | undefined;
  const diagnostics: AskDiagnostics = { synthesisIssues: [], toolExecutions: [] };
  const telemetry = (): AskTelemetry => ({
    elapsedMs: elapsed(), providerCalls: provider?.requests.length ?? 0, requests: provider?.requests ?? [], diagnostics,
  });
  function fail(code: AskErrorCode, detail?: string, retryAfter?: number) {
    const [status, message] = errors[code];
    const extra = new Headers(headers);
    if (code === "method_not_allowed") extra.set("Allow", "POST");
    if (status === 429 && retryAfter !== undefined && Number.isSafeInteger(retryAfter) && retryAfter > 0) {
      extra.set("Retry-After", String(retryAfter));
    }
    return Response.json({ status: "error", code, message: detail ?? message, telemetry: telemetry() } satisfies AskError,
      { status, headers: extra });
  }

  if (request.method !== "POST") return fail("method_not_allowed");
  const access = askAccess(request, env);
  if (access.status !== "available") return fail(access.status);

  try {
    const input = await readAskRequest(request, clock);
    if (admit) {
      let result: Awaited<ReturnType<AskAdmission>>;
      try {
        result = await clock.run((signal) => admit({ request, signal, turnstileToken: input.turnstileToken }));
      } catch (error) {
        if (error instanceof AskFailure && error.code === "timeout") throw error;
        return fail("admission_unavailable");
      }
      if (!result.allowed) return fail(result.code, undefined, result.retryAfter);
    }
    const analytics = await clock.run(() => openAnalytics(env.DB));
    const [dimensions, conversation] = await clock.run(() => Promise.all([
      analytics.dimensions(),
      openConversation(access.contextKey, request.headers.get("Cookie"), input.threadId, input.contextToken, analytics.dataset),
    ]));
    provider = createProvider(access.ai, clock);
    const { answer, results } = await runTurn(input, analytics, dimensions, conversation, provider, clock, elapsed, diagnostics);
    const usable = answer.status === "answered" || answer.status === "partial" ? results : [];
    const contextToken = await clock.run(() => conversation.next(usable, answer.metrics.map(({ id }) => id)));
    return Response.json(validateAnswer({ ...answer, telemetry: telemetry(), contextToken }),
      { headers: { ...headers, "Set-Cookie": conversation.cookie } });
  } catch (error) {
    if (error instanceof AskFailure) return fail(error.code, error.code === "invalid_request" ? error.message : undefined);
    if (error instanceof DatasetUnavailableError) return fail("dataset_unavailable");
    if (error instanceof AnalyticsInputError) return fail("tool_rejected");
    return fail("analysis_failed");
  }
}
