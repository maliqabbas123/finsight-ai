import { askLimits } from "../../shared/assistant";
import type { AskErrorCode } from "../../shared/assistant";

export class AskFailure extends Error {
  readonly code: AskErrorCode;
  constructor(code: AskErrorCode, message = code as string) {
    super(message);
    this.code = code;
  }
}

export const utf8Bytes = (value: string) => new TextEncoder().encode(value).byteLength;

export function deadline(now = () => performance.now(), totalMs: number = askLimits.turnMs) {
  const end = now() + totalMs;
  const check = () => {
    if (now() >= end) throw new AskFailure("timeout");
  };
  return {
    check,
    async run<T>(action: (signal: AbortSignal) => Promise<T>, maxMs: number = totalMs): Promise<T> {
      check();
      const remaining = Math.min(end - now(), maxMs);
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timerResult = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new AskFailure("timeout"));
            controller.abort();
          }, remaining);
        });
        const result = await Promise.race([action(controller.signal), timerResult]);
        check();
        return result;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export type Deadline = ReturnType<typeof deadline>;
