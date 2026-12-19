import { z } from "zod";
import type { AskAllowance } from "../../shared/assistant";
import { AskFailure } from "./limits";
import type { Deadline } from "./limits";

const dayMs = 86_400_000;
const minuteMs = 60_000;
const challengeLifetimeMs = 300_000;
const clockSkewMs = 30_000;
const verifyMs = 3_000;
const encoder = new TextEncoder();
export const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);
export const validSigningKey = (value?: string): value is string => typeof value === "string" && /^[!-~]{32,256}$/.test(value);

export type PublicSettings = {
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_HOSTNAME?: string;
  TURNSTILE_ACTION?: string;
  FINSIGHT_VISITOR_KEY?: string;
  FINSIGHT_CONTEXT_KEY?: string;
  AI_GLOBAL_DAILY_LIMIT?: string;
  AI_VISITOR_DAILY_LIMIT?: string;
  AI_VISITOR_MINUTE_LIMIT?: string;
};

function limit(value: string | undefined, maximum: number) {
  if (value && /^[1-9][0-9]?$/.test(value) && Number(value) <= maximum) return Number(value);
}

export function publicConfiguration(env: PublicSettings) {
  const { TURNSTILE_SITE_KEY: siteKey, TURNSTILE_SECRET_KEY: secret, TURNSTILE_HOSTNAME: hostname,
    TURNSTILE_ACTION: action, FINSIGHT_VISITOR_KEY: visitorKey, FINSIGHT_CONTEXT_KEY: contextKey } = env;
  const turnstileKey = /^[A-Za-z0-9_-]{20,128}$/;
  // Reject all documented dummy keys, including the interaction and duplicate fixtures.
  const dummy = /^[123]x0{15,}[A-Z]{2}$/i;
  const globalLimit = limit(env.AI_GLOBAL_DAILY_LIMIT, 25);
  const visitorLimit = limit(env.AI_VISITOR_DAILY_LIMIT, 4);
  const minuteLimit = limit(env.AI_VISITOR_MINUTE_LIMIT, 2);
  if (!siteKey || !turnstileKey.test(siteKey) || dummy.test(siteKey) ||
      !secret || !turnstileKey.test(secret) || dummy.test(secret) || siteKey === secret ||
      !hostname || hostname.length > 253 || loopback.has(hostname) ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(hostname) ||
      !action || !/^[A-Za-z0-9_-]{1,32}$/.test(action) ||
      !validSigningKey(visitorKey) || !validSigningKey(contextKey) || new Set([visitorKey, contextKey, secret, siteKey]).size !== 4 ||
      !globalLimit || !visitorLimit || !minuteLimit) return;
  return { siteKey, secret, hostname, action, visitorKey, contextKey, globalLimit, visitorLimit, minuteLimit };
}

export type PublicConfiguration = NonNullable<ReturnType<typeof publicConfiguration>>;
export const requestIdPattern = /^\d{13}\.[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function freshRequestId(id: string, now: number) {
  const created = Number(id.split(".")[0]);
  return created > now - dayMs && created <= now + clockSkewMs;
}

const verification = z.discriminatedUnion("success", [
  z.object({ success: z.literal(true), hostname: z.string(), action: z.string(), challenge_ts: z.iso.datetime({ offset: true }) }),
  z.object({ success: z.literal(false), "error-codes": z.array(z.string()).min(1) }),
]);

export function challengeFresh(timestamp: number, now = Date.now()) {
  return timestamp <= now + clockSkewMs && timestamp > now - challengeLifetimeMs;
}

export async function verifyChallenge(config: PublicConfiguration, token: string, clock: Deadline) {
  const result = await clock.run(async (signal) => {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      // The deployed compatibility date predates support for redirect: "error".
      // Inspect the original response without forwarding the secret-bearing POST.
      method: "POST", redirect: "manual", signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: config.secret, response: token }),
    });
    if (!response.ok) throw new AskFailure("admission_unavailable");
    return verification.parse(await response.json());
  }, verifyMs).catch(() => { throw new AskFailure("admission_unavailable"); });

  if (!result.success) {
    const clientError = result["error-codes"].every((code) =>
      code === "timeout-or-duplicate" || code === "invalid-input-response" || code === "missing-input-response");
    throw new AskFailure(clientError ? "challenge_required" : "admission_unavailable");
  }
  const issued = Date.parse(result.challenge_ts);
  if (result.hostname !== config.hostname || result.action !== config.action || !challengeFresh(issued)) {
    throw new AskFailure("challenge_required");
  }
  return issued;
}

async function digest(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const counts = `
  SELECT
    (SELECT count(*) FROM ask_admissions WHERE accepted_at >= ?1 AND accepted_at < ?2) AS global_count,
    (SELECT count(*) FROM ask_admissions WHERE visitor_digest = ?3 AND accepted_at >= ?1 AND accepted_at < ?2) AS visitor_count,
    (SELECT count(*) FROM ask_admissions WHERE visitor_digest = ?3 AND accepted_at >= ?4 AND accepted_at < ?5) AS minute_count,
    EXISTS (SELECT 1 FROM ask_admissions WHERE request_id = ?6) AS duplicate_request,
    EXISTS (SELECT 1 FROM ask_admissions WHERE challenge_digest = ?7) AS duplicate_challenge
`;
type Usage = { global_count: number; visitor_count: number; minute_count: number; duplicate_request: number; duplicate_challenge: number };
type Rejection = "duplicate_request" | "challenge_required" | "global_daily_limit" | "visitor_daily_limit" | "visitor_rate_limit";

export async function reservePublicTurn(db: D1Database, config: PublicConfiguration, visitorId: string,
  requestId: string, token: string, clock: Deadline): Promise<
    { allowed: true; allowance: AskAllowance } |
    { allowed: false; code: Rejection; allowance: AskAllowance; retryAfter?: number }
  > {
  const [visitor, challenge] = await clock.run(() => Promise.all([digest(visitorId), digest(token)]));
  const now = Date.now();
  const day = Math.floor(now / dayMs) * dayMs;
  const minute = Math.floor(now / minuteMs) * minuteMs;
  const resetAt = day + dayMs;
  const nextMinute = minute + minuteMs;
  const scope = [day, resetAt, visitor, minute, nextMinute, requestId, challenge];
  const result = await clock.run(() => db.batch<Usage>([
    // Both replay keys outlive the 24h request ID and the five-minute challenge. Cleanup is bounded.
    db.prepare(`DELETE FROM ask_admissions WHERE request_id IN (
      SELECT request_id FROM ask_admissions WHERE accepted_at < ? ORDER BY accepted_at LIMIT 25
    )`).bind(now - 2 * dayMs),
    db.prepare(`INSERT INTO ask_admissions (request_id, challenge_digest, visitor_digest, accepted_at)
      SELECT ?6, ?7, ?3, ?8 FROM (${counts})
      WHERE duplicate_request = 0 AND duplicate_challenge = 0
        AND global_count < ?9 AND visitor_count < ?10 AND minute_count < ?11
    `).bind(...scope, now, config.globalLimit, config.visitorLimit, config.minuteLimit),
    db.prepare(counts).bind(...scope),
  ])).catch(() => { throw new AskFailure("admission_unavailable"); });
  const row = result[2]?.results[0];
  const inserted = result[1]?.meta?.changes;
  if (result.length !== 3 || result.some(({ success }) => !success) || !row || (inserted !== 0 && inserted !== 1) ||
      ![row.global_count, row.visitor_count, row.minute_count].every((value) => Number.isSafeInteger(value) && value >= 0) ||
      ![row.duplicate_request, row.duplicate_challenge].every((value) => value === 0 || value === 1)) {
    throw new AskFailure("admission_unavailable");
  }
  const allowance: AskAllowance = {
    remaining: Math.max(0, Math.min(config.globalLimit - row.global_count, config.visitorLimit - row.visitor_count)),
    resetAt: new Date(resetAt).toISOString(),
  };
  if (inserted === 1) return { allowed: true, allowance };
  if (row.duplicate_request) return { allowed: false, code: "duplicate_request", allowance };
  if (row.duplicate_challenge) return { allowed: false, code: "challenge_required", allowance };
  const code = row.global_count >= config.globalLimit ? "global_daily_limit"
    : row.visitor_count >= config.visitorLimit ? "visitor_daily_limit"
      : row.minute_count >= config.minuteLimit ? "visitor_rate_limit" : undefined;
  if (!code) throw new AskFailure("admission_unavailable");
  const until = code === "visitor_rate_limit" ? nextMinute : resetAt;
  return { allowed: false, code, allowance, retryAfter: Math.max(1, Math.ceil((until - Date.now()) / 1000)) };
}
