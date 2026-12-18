import type { Dataset } from "../../shared/analytics";
import { periodText } from "../analytics/periods";
import type { ToolResult } from "./tools";

const visitorCookie = "finsight_visitor";
const publicCookie = "__Secure-finsight_visitor";
const lifetime = 24 * 60 * 60;
const visitorLifetime = 7 * lifetime;
const encoder = new TextEncoder();

type Anchor = {
  tool: string; period?: string; baseline?: string; asOf?: string; customerId?: string;
  serviceLineId?: string; categoryId?: string; metricKeys: string[];
};
type Context = { v: 1; visitor: string; thread: string; digest: string; version: string; exp: number; anchors: Anchor[] };
type Visitor = { id: string; exp: number };

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
function decode(value: string) {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
}

async function signer(secret: string, now: () => number) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  const current = () => Math.floor(now() / 1000);
  const message = (purpose: "visitor" | "context", payload: string) => encoder.encode(`finsight:${purpose}:v1:${payload}`);

  async function sign(purpose: "visitor" | "context", value: Visitor | Context) {
    const payload = encode(encoder.encode(JSON.stringify(value)));
    const signature = await crypto.subtle.sign("HMAC", key, message(purpose, payload));
    return `${payload}.${encode(new Uint8Array(signature))}`;
  }
  async function verify<T extends Visitor | Context>(purpose: "visitor" | "context", token?: string): Promise<T | undefined> {
    if (!token || token.length > 3072 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return;
    try {
      const [payload, signature] = token.split(".");
      if (!await crypto.subtle.verify("HMAC", key, decode(signature), message(purpose, payload))) return;
      const signed: T = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decode(payload)));
      if (Number.isSafeInteger(signed.exp) && signed.exp > current()) return signed;
    } catch {
      return;
    }
  }

  return { sign, verify, current };
}

export async function openVisitor(secret: string, header: string | null, secure: boolean, now = Date.now) {
  const { sign, verify, current } = await signer(secret, now);
  const name = secure ? publicCookie : visitorCookie;
  const matches = header?.split(";").map((part) => part.trim()).filter((part) => part.startsWith(name + "="));
  const verified = matches?.length === 1 ? await verify<Visitor>("visitor", matches[0].slice(name.length + 1)) : undefined;
  const visitor = verified ?? { id: crypto.randomUUID(), exp: current() + (secure ? visitorLifetime : lifetime) };
  const attributes = secure ? "Secure; SameSite=Lax; Path=/api" : "SameSite=Strict; Path=/api/ask";
  return {
    ...visitor, existing: !!verified,
    cookie: `${name}=${await sign("visitor", visitor)}; HttpOnly; ${attributes}; Max-Age=${visitor.exp - current()}`,
  };
}

export async function openConversation(
  secret: string, cookie: string | null, thread: string, contextToken: string | undefined, dataset: Dataset, now = Date.now,
  publicVisitor?: Awaited<ReturnType<typeof openVisitor>>,
) {
  const { sign, verify, current } = await signer(secret, now);
  const visitor = publicVisitor ?? await openVisitor(secret, cookie, false, now);
  const previous = await verify<Context>("context", contextToken);
  const anchors = previous?.v === 1 && previous.visitor === visitor.id && previous.thread === thread &&
    previous.digest === dataset.digest && previous.version === dataset.version ? previous.anchors : [];
  const latestComparison = anchors.findLast(({ period, baseline }) => period && baseline);
  return {
    anchors,
    comparison: latestComparison?.period && latestComparison.baseline
      ? { targetPeriod: latestComparison.period, baselinePeriod: latestComparison.baseline }
      : undefined,
    cookie: visitor.cookie,
    async next(results: ToolResult[], selectedIds: string[]) {
      const recent = results.filter((result) => result.activity.status === "available").map((result): Anchor => {
        const { scope, name, id } = result.activity;
        const metricKeys = selectedIds.filter((metricId) => metricId.startsWith(`${id}.`)).slice(0, 4).map((metricId) => metricId.slice(id.length + 1));
        return {
          tool: name, period: scope.period && periodText(scope.period), baseline: scope.baseline && periodText(scope.baseline),
          asOf: scope.asOf, customerId: scope.customerId ?? result.contextCustomerId, serviceLineId: scope.serviceLineId,
          categoryId: scope.categoryId, metricKeys,
        };
      });
      const merged = [...new Map([...anchors, ...recent].reverse().map((anchor) => [JSON.stringify(anchor), anchor])).values()].slice(0, 4);
      if (merged.length) return sign("context", {
        v: 1, visitor: visitor.id, thread, digest: dataset.digest, version: dataset.version,
        exp: Math.min(visitor.exp, current() + lifetime), anchors: merged.reverse(),
      });
    },
  };
}

export type Conversation = Awaited<ReturnType<typeof openConversation>>;
