import { vi } from "vitest";
import type { WorkersAiBinding } from "../src/worker/agent/provider.ts";

export function toolCall(name: string, args: object | string, id = "call_1") {
  return { id, type: "function" as const, function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } };
}

export const toolReply = (...calls: ReturnType<typeof toolCall>[]) => ({
  choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: calls } }],
});
export const finalReply = (value: unknown) => ({
  choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(value) } }],
  usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130, neurons: 9.25 },
});
export const select = (...facts: string[]) => finalReply({ status: "answered", facts });

export function scripted(...replies: unknown[]) {
  return { run: vi.fn<WorkersAiBinding["run"]>(async () => {
    if (!replies.length) throw new Error("Unexpected provider call");
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  }) };
}
