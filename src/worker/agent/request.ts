import { z } from "zod";
import { askLimits } from "../../shared/assistant";
import type { AskRequest } from "../../shared/assistant";
import { demo } from "../../shared/demo";
import { parsePeriodText, resolvePeriod } from "../analytics/periods";
import { AskFailure, utf8Bytes } from "./limits";
import type { Deadline } from "./limits";
import { requestIdPattern } from "./public-access";

const question = z.string().trim().min(1).max(askLimits.questionChars);
const requestSchema = z.strictObject({
  threadId: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  question,
  history: z.array(question).max(askLimits.historyMessages).optional(),
  overviewPeriod: z.string().min(1).max(24).optional(),
  contextToken: z.string().min(1).max(3072).optional(),
  turnstileToken: z.string().regex(/^[!-~]{1,2048}$/).optional(),
  requestId: z.string().regex(requestIdPattern).optional(),
});

export function validateAsk(value: unknown): AskRequest {
  const parsed = requestSchema.safeParse(value);
  if (!parsed.success || utf8Bytes(JSON.stringify(parsed.data.history ?? [])) > askLimits.historyBytes) {
    throw new AskFailure("invalid_request", "Send a question, a valid thread ID, and up to four short prior user messages.");
  }
  if (parsed.data.overviewPeriod) {
    try {
      resolvePeriod(parsePeriodText(parsed.data.overviewPeriod), demo.reportingDate);
    } catch {
      throw new AskFailure("invalid_request", "The Overview period is invalid.");
    }
  }
  return parsed.data;
}

export async function readAskRequest(request: Request, clock: Deadline) {
  const length = request.headers.get("Content-Length");
  if (length !== null && (!/^[0-9]+$/.test(length) || Number(length) > askLimits.bodyBytes)) {
    throw new AskFailure("input_limit");
  }
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json" || !request.body) {
    throw new AskFailure("invalid_request", "Send a JSON request body.");
  }
  const reader = request.body.getReader();
  try {
    return await clock.run(async (signal) => {
      signal.addEventListener("abort", () => { void reader.cancel().catch(() => undefined); }, { once: true });
      const bytes = new Uint8Array(askLimits.bodyBytes);
      let size = 0;
      while (true) {
        const read = await reader.read();
        if (read.done) break;
        if (read.value.byteLength > bytes.length - size) {
          void reader.cancel().catch(() => undefined);
          throw new AskFailure("input_limit");
        }
        bytes.set(read.value, size);
        size += read.value.byteLength;
      }
      let body: unknown;
      try { body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size))); }
      catch { throw new AskFailure("invalid_request", "Send a valid JSON object."); }
      return validateAsk(body);
    });
  } finally {
    reader.releaseLock();
  }
}
