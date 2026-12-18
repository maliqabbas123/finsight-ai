import { readFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { makeExecute } from "../scripts/ledger-cli.ts";
import type { SqlRow } from "../scripts/ledger-schema.ts";

const config = "local test/wrangler.production.jsonc";
const reply = (...rows: SqlRow[][]) => ({
  stdout: JSON.stringify(rows.map((results) => ({ success: true, results, meta: { duration: 1 } }))),
});

it("uses Wrangler remote query execution and preserves SELECT and RETURNING rows in order", async () => {
  const run = vi.fn(async () => reply([{ text: "A; B", notes: null }], [], [{ status: "ready" }]));
  const execute = makeExecute(config, run);
  const statements = ["SELECT 'A; B' AS text, NULL AS notes", "PRAGMA foreign_key_check",
    "UPDATE demo_dataset SET status = 'ready' RETURNING status"];
  await expect(execute(statements)).resolves.toEqual([[{ text: "A; B", notes: null }], [], [{ status: "ready" }]]);
  expect(run).toHaveBeenCalledOnce();
  expect(run).toHaveBeenCalledWith(["--remote", "--config", config, "--json", "--command", statements.join(";\n") + ";"]);
});

it("completes each bounded remote batch before moving to the next", async () => {
  const statements = Array.from({ length: 12 }, (_, index) => `SELECT ${index} AS position`);
  const first = Promise.withResolvers<{ stdout: string }>();
  const run = vi.fn(async () => reply([{ position: 10 }], [{ position: 11 }])).mockImplementationOnce(() => first.promise);
  const result = makeExecute(config, run)(statements);
  expect(run).toHaveBeenCalledOnce();
  first.resolve(reply(...statements.slice(0, 10).map((_, position) => [{ position }])));
  await expect(result).resolves.toEqual(statements.map((_, position) => [{ position }]));
  expect(run).toHaveBeenCalledTimes(2);
  expect(run).toHaveBeenNthCalledWith(1, ["--remote", "--config", config, "--json", "--command", statements.slice(0, 10).join(";\n") + ";"]);
  expect(run).toHaveBeenNthCalledWith(2, ["--remote", "--config", config, "--json", "--command", statements.slice(10).join(";\n") + ";"]);
});

it("bounds remote SQL by UTF-8 bytes and rejects oversize statements before dispatch", async () => {
  const wideStatement = `SELECT '${"£".repeat(7_000)}'`;
  const run = vi.fn(async () => reply([]));
  const execute = makeExecute(config, run);
  await expect(execute([wideStatement, wideStatement])).resolves.toEqual([[], []]);
  expect(run).toHaveBeenCalledTimes(2);
  run.mockClear();
  await expect(execute(["SELECT 1", `SELECT '${"£".repeat(12_000)}'`])).rejects.toThrow(/statement 2 exceeds/);
  expect(run).not.toHaveBeenCalled();
});

it.each([
  ["bulk import progress", "├ Checking if file needs uploading", /invalid D1 query JSON/],
  ["prefixed JSON", "├ Checking\n" + reply([]).stdout, /invalid D1 query JSON/],
  ["truncated JSON", "[{\"success\":true", /invalid D1 query JSON/],
  ["error envelope", '{"error":{"text":"query failed"}}', /one D1 query result per statement/],
  ["wrong count", reply([], []).stdout, /one D1 query result per statement/],
  ["bulk import statistics", '[{"success":true,"results":[{"Total queries executed":1}],"finalBookmark":"bookmark"}]', /invalid D1 query result/],
  ["unsuccessful query", '[{"success":false,"results":[]}]', /D1 query failed for statement 1/],
  ["missing result rows", '[{"success":true}]', /invalid D1 query result/],
  ["malformed result row", '[{"success":true,"results":[{"value":{}}]}]', /invalid D1 query result/],
] as const)("rejects %s from Wrangler", async (_, stdout, error) => {
  await expect(makeExecute(config, async () => ({ stdout }))(["SELECT 1"])).rejects.toThrow(error);
});

it("stops after an unsuccessful remote statement", async () => {
  const run = vi.fn(async () => reply(...Array.from({ length: 10 }, () => [])))
    .mockResolvedValueOnce(reply(...Array.from({ length: 10 }, () => [])))
    .mockResolvedValueOnce({ stdout: JSON.stringify([
      { success: false }, ...Array.from({ length: 9 }, () => ({ success: true, results: [] })),
    ]) });
  const statements = Array.from({ length: 21 }, () => "SELECT 1");
  await expect(makeExecute(config, run)(statements)).rejects.toThrow("D1 query failed for statement 11.");
  expect(run).toHaveBeenCalledTimes(2);
});

it("keeps the local SQL file execution path", async () => {
  const run = vi.fn(async (args: string[]) => {
    expect(args.slice(0, 3)).toEqual(["--local", "--json", "--file"]);
    expect(await readFile(args[3], "utf8")).toBe("SELECT 1;\nSELECT 2;");
    return { stdout: "\n" + reply([{ value: 1 }], [{ value: 2 }]).stdout + "\n" };
  });
  await expect(makeExecute(undefined, run)(["SELECT 1", "SELECT 2"])).resolves.toEqual([[{ value: 1 }], [{ value: 2 }]]);
  await expect(readFile(run.mock.calls[0][0][3])).rejects.toMatchObject({ code: "ENOENT" });
});
