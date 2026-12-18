import type { Dataset, Period, SourceEntity } from "./analytics";

export type AskAccess = "available" | "ai_disabled" | "forbidden";
export type AskChallenge = { siteKey: string; action: string; verificationOnly?: boolean };
export type AskAllowance = { remaining: number; resetAt: string };

export const askLimits = {
  bodyBytes: 12 * 1024, questionChars: 1000, historyMessages: 4, historyBytes: 3 * 1024,
  payloadBytes: 20 * 1024, outputBytes: 4096, completionTokens: 768,
  providerCalls: 4, toolRounds: 3, toolExecutions: 4, providerMs: 12_000, turnMs: 30_000,
} as const;

export type AskRequest = {
  threadId: string;
  question: string;
  history?: string[];
  overviewPeriod?: string;
  contextToken?: string;
  turnstileToken?: string;
  requestId?: string;
};

export type AssistantScope = {
  period?: Period; baseline?: Period; asOf?: string; basis?: "previous" | "year-over-year" | "explicit";
  customerId?: string; serviceLineId?: string; categoryId?: string;
  limit?: number; topN?: number; list?: "open" | "overdue"; groupBy?: "month";
};
export type MetricUnit = "pence" | "basis_points" | "percentage_point_basis_points" | "count";
export type AssistantMetric = {
  id: string; toolRunId: string; label: string; unit: MetricUnit;
  value: number | null; reason: string | null;
};
export type AssistantTable = {
  id: string; toolRunId: string; title: string;
  columns: Array<{ label: string; unit: MetricUnit | "text" }>;
  rows: Array<Array<string | number | null>>;
};
export type AssistantChart = {
  id: string; toolRunId: string; title: string; kind: "line" | "bar"; unit: MetricUnit;
  categories: string[]; series: Array<{ label: string; values: Array<number | null> }>;
};
export type ToolActivity = {
  id: string; name: string; args: Record<string, string | number>; scope: AssistantScope;
  status: "available" | "unavailable"; note?: string; sources: readonly SourceEntity[];
  calculations: readonly string[]; limitations: readonly string[]; elapsedMs: number;
};
export type InferenceUsage = { promptTokens?: number; completionTokens?: number; totalTokens?: number; neurons?: number };
export type SynthesisIssue = "invalid_json" | "invalid_plan" | "invalid_reference" | "no_evidence"
  | "missing_report_evidence" | "scope_mismatch" | "unsupported_capability" | "provider_malformed" | "provider_truncated" | "turn_limit";
export type ProviderInterruption = "timeout" | "provider_failure" | "provider_quota" | "provider_malformed" | "provider_truncated";
export type AskDiagnostics = {
  synthesisIssues: SynthesisIssue[];
  toolExecutions: Array<{ name: string; outcome: ToolActivity["status"] | "failed"; scope?: AssistantScope }>;
  comparisonPeriod?: "target" | "baseline";
  schemaFailure?: "invalid_status" | "unexpected_fields" | "invalid_selectors" | "invalid_reason";
  scopeCorrections?: Array<{ name: string; proposed: AssistantScope; applied: AssistantScope }>;
  completion?: "early" | "direct" | "provider_final" | "deterministic_recovery";
  additionalProviderRequests?: number;
  providerFailureAfterTools?: ProviderInterruption;
};
export type AskTelemetry = {
  elapsedMs: number;
  providerCalls: number;
  requests: Array<{ elapsedMs: number; usage?: InferenceUsage }>;
  diagnostics?: AskDiagnostics;
};

type AssistantBase = {
  summary: string; findings: Array<{ text: string; metricId: string }>;
  metrics: AssistantMetric[]; charts: AssistantChart[]; tables: AssistantTable[];
  tools: ToolActivity[]; dataset: Dataset; followUps: string[];
  contextToken?: string; telemetry: AskTelemetry; allowance?: AskAllowance;
};
export type Clarification = "period" | "metric" | "customer" | "baseline";
export type Unsupported = "scoped_profitability" | "cash" | "statutory_profit" | "causation" | "outside_analytics" | "unauthorized";
export type AskAnswer = AssistantBase & (
  | { status: "answered" }
  | { status: "partial"; reason: "unavailable_data" | "invalid_synthesis" | "turn_limit" | "unsupported_capability" | "provider_interrupted" }
  | { status: "clarification"; reason: Clarification }
  | { status: "unsupported"; reason: Unsupported }
);

export type AskErrorCode = "invalid_request" | "method_not_allowed" | "ai_disabled" | "forbidden"
  | "challenge_required" | "admission_unavailable" | "usage_limit" | "provider_quota" | "dataset_unavailable"
  | "visitor_required" | "duplicate_request" | "visitor_daily_limit" | "global_daily_limit" | "visitor_rate_limit" | "verification_only"
  | "timeout" | "provider_failure" | "provider_malformed" | "provider_truncated"
  | "tool_rejected" | "analysis_failed" | "turn_limit" | "input_limit" | "invalid_synthesis";
export type AskError = { status: "error"; code: AskErrorCode; message: string; telemetry: AskTelemetry; allowance?: AskAllowance };
export type AskResponse = AskAnswer | AskError;
