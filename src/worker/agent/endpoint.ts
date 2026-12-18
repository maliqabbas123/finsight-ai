import type { AskAccess, AskAllowance, AskDiagnostics, AskError, AskErrorCode, AskTelemetry } from "../../shared/assistant";
import { DatasetUnavailableError, openAnalytics } from "../analytics";
import { AnalyticsInputError } from "../analytics/periods";
import { validateAnswer } from "./answer";
import { openConversation, openVisitor } from "./context";
import { AskFailure, deadline } from "./limits";
import { createProvider } from "./provider";
import type { WorkersAiBinding } from "./provider";
import { challengeFresh, freshRequestId, loopback, publicConfiguration, reservePublicTurn, validSigningKey, verifyChallenge } from "./public-access";
import type { PublicConfiguration, PublicSettings } from "./public-access";
import { readAskRequest } from "./request";
import { runTurn } from "./turn";

export type AskEnvironment = PublicSettings & {
  DB: D1Database; AI?: WorkersAiBinding; AI_ENABLED?: string; AI_MODE?: string; AI_ADMISSION_CHECKS?: string;
  FINSIGHT_ACCEPTANCE_KEY?: string;
};

// Optional loopback test hook. Public admission always uses Siteverify and D1.
export type AskAdmission = (input: {
  request: Request; turnstileToken?: string; signal: AbortSignal;
}) => Promise<{ allowed: true } | { allowed: false; code: "challenge_required" | "usage_limit" | "admission_unavailable"; retryAfter?: number }>;

const errors: Record<AskErrorCode, [number, string]> = {
  invalid_request: [400, "Check the question and conversation fields."],
  method_not_allowed: [405, "Use POST for Ask FinSight."],
  ai_disabled: [503, "Ask FinSight is disabled in this environment."],
  forbidden: [403, "This request is not authorized to use Ask FinSight."],
  challenge_required: [403, "Verification expired or could not be confirmed. Complete a fresh challenge and send again."],
  admission_unavailable: [503, "Request verification is temporarily unavailable."],
  usage_limit: [429, "The Ask FinSight usage limit has been reached."],
  visitor_required: [403, "Enable cookies for Ask FinSight and send again after verification."],
  duplicate_request: [409, "This submission was already accepted. It will not be run again."],
  visitor_daily_limit: [429, "This browser has reached its daily Ask FinSight limit. It resets at midnight UTC."],
  global_daily_limit: [429, "FinSight has reached its daily public limit. It resets at midnight UTC."],
  visitor_rate_limit: [429, "Too many questions in this minute. Wait briefly and verify again."],
  verification_only: [503, "Verification succeeded. Financial inference is disabled during release checks."],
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

function sameSecret(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= received.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

export function askAccess(request: Request, env: AskEnvironment):
  | { status: "available"; mode: "acceptance"; ai: WorkersAiBinding; contextKey: string }
  | { status: "available"; mode: "public"; ai?: WorkersAiBinding; config: PublicConfiguration }
  | { status: Exclude<AskAccess, "available"> } {
  const { AI, AI_ENABLED, AI_MODE, AI_ADMISSION_CHECKS, FINSIGHT_ACCEPTANCE_KEY: operator, FINSIGHT_CONTEXT_KEY: contextKey } = env;
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const crossOrigin = (origin !== null && origin !== url.origin) || request.headers.get("Sec-Fetch-Site") === "cross-site";
  if (AI_MODE === "public") {
    const verificationOnly = AI_ENABLED === "false" && AI_ADMISSION_CHECKS === "true";
    const inference = AI_ENABLED === "true" && (AI_ADMISSION_CHECKS === undefined || AI_ADMISSION_CHECKS === "false") ? AI : undefined;
    if (!inference && !verificationOnly) return { status: "ai_disabled" };
    const config = publicConfiguration(env);
    if (!config) return { status: "ai_disabled" };
    if (url.origin !== `https://${config.hostname}` || crossOrigin || (request.method === "POST" && origin === null)) {
      return { status: "forbidden" };
    }
    return { status: "available", mode: "public", ai: inference, config };
  }
  if (AI_MODE !== "acceptance" || AI_ENABLED !== "true" || !AI || !validSigningKey(operator) ||
      !validSigningKey(contextKey) || operator === contextKey) {
    return { status: "ai_disabled" };
  }
  if (!loopback.has(url.hostname) || crossOrigin || !sameSecret(request.headers.get("Authorization") ?? "", `Bearer ${operator}`)) {
    return { status: "forbidden" };
  }
  return { status: "available", mode: "acceptance", ai: AI, contextKey };
}

export async function askStatus(request: Request, env: AskEnvironment, responseHeaders: Headers) {
  const access = askAccess(request, env);
  if (access.status !== "available" || access.mode !== "public") return { askAccess: access.status };
  try {
    const visitor = await openVisitor(access.config.visitorKey, request.headers.get("Cookie"), true);
    if (!visitor.existing) responseHeaders.set("Set-Cookie", visitor.cookie);
    return { askAccess: access.status,
      turnstile: { siteKey: access.config.siteKey, action: access.config.action, verificationOnly: !access.ai } };
  } catch {
    return { askAccess: "ai_disabled" as const };
  }
}

export async function handleAsk(request: Request, env: AskEnvironment, admit?: AskAdmission) {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const clock = deadline();
  let provider: ReturnType<typeof createProvider> | undefined;
  let allowance: AskAllowance | undefined;
  const responseHeaders = new Headers(headers);
  const diagnostics: AskDiagnostics = { synthesisIssues: [], toolExecutions: [] };
  const telemetry = (): AskTelemetry => ({
    elapsedMs: elapsed(), providerCalls: provider?.requests.length ?? 0, requests: provider?.requests ?? [], diagnostics,
  });
  function fail(code: AskErrorCode, detail?: string, retryAfter?: number) {
    const [status, message] = errors[code];
    const extra = new Headers(responseHeaders);
    if (code === "method_not_allowed") extra.set("Allow", "POST");
    if (status === 429 && retryAfter !== undefined && Number.isSafeInteger(retryAfter) && retryAfter > 0) {
      extra.set("Retry-After", String(retryAfter));
    }
    return Response.json({ status: "error", code, message: detail ?? message, telemetry: telemetry(), allowance } satisfies AskError,
      { status, headers: extra });
  }

  if (request.method !== "POST") return fail("method_not_allowed");
  const access = askAccess(request, env);
  if (access.status !== "available") return fail(access.status);

  try {
    const input = await readAskRequest(request, clock);
    const cookie = request.headers.get("Cookie");
    let visitor: Awaited<ReturnType<typeof openVisitor>> | undefined;
    let issued: number | undefined;
    if (access.mode === "public") {
      if (!input.requestId || !freshRequestId(input.requestId, Date.now())) return fail("invalid_request", "Send a fresh request ID.");
      if (!input.turnstileToken) return fail("challenge_required");
      visitor = await clock.run(() => openVisitor(access.config.visitorKey, cookie, true));
      if (!visitor.existing) {
        responseHeaders.set("Set-Cookie", visitor.cookie);
        return fail("visitor_required");
      }
      issued = await verifyChallenge(access.config, input.turnstileToken, clock);
    } else if (admit) {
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
    if (access.mode === "public") {
      if (!visitor || !input.requestId || !input.turnstileToken || issued === undefined || !challengeFresh(issued)) {
        return fail("challenge_required");
      }
      const reservation = await reservePublicTurn(env.DB, access.config, visitor.id, input.requestId, input.turnstileToken, clock);
      allowance = reservation.allowance;
      if (!reservation.allowed) return fail(reservation.code, undefined, reservation.retryAfter);
    }
    if (!access.ai) return fail("verification_only");
    const contextKey = access.mode === "public" ? access.config.contextKey : access.contextKey;
    const [dimensions, conversation] = await clock.run(() => Promise.all([
      analytics.dimensions(),
      openConversation(contextKey, cookie, input.threadId, input.contextToken, analytics.dataset, Date.now, visitor),
    ]));
    provider = createProvider(access.ai, clock);
    const { answer, results } = await runTurn(input, analytics, dimensions, conversation, provider, clock, elapsed, diagnostics);
    const usable = answer.status === "answered" || answer.status === "partial" ? results : [];
    const contextToken = await clock.run(() => conversation.next(usable, answer.metrics.map(({ id }) => id)));
    if (access.mode === "acceptance") responseHeaders.set("Set-Cookie", conversation.cookie);
    return Response.json(validateAnswer({ ...answer, telemetry: telemetry(), contextToken, allowance }), { headers: responseHeaders });
  } catch (error) {
    if (error instanceof AskFailure) return fail(error.code, error.code === "invalid_request" ? error.message : undefined);
    if (error instanceof DatasetUnavailableError) return fail("dataset_unavailable");
    if (error instanceof AnalyticsInputError) return fail("tool_rejected");
    return fail("analysis_failed");
  }
}
