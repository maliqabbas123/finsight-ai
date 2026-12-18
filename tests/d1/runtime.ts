import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Execute } from "../../scripts/import-ledger.ts";
import type { SqlRow, SqlValue } from "../../scripts/ledger-schema.ts";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const workerd = join(dirname(require.resolve("workerd/package.json")), "bin", "workerd");
type Statement = { sql: string; params: SqlValue[] };
type BatchResult = D1Result<SqlRow>[];
type ParallelResult = { ok: true; results: BatchResult } | { ok: false };

export async function createLocalD1() {
  const directory = await mkdtemp(join(tmpdir(), "finsight-d1-"));
  const state = join(directory, "state");
  const config = join(directory, "runtime.capnp");
  await mkdir(state);
  await copyFile("tests/d1/runtime.capnp", config);
  await copyFile("tests/d1/test.worker.js", join(directory, "test.worker.js"));

  async function workerdCall<T>(payload: { batch: Statement[] } | { parallel: Statement[][] }): Promise<T> {
    await writeFile(join(directory, "statements.json"), JSON.stringify(payload));
    try {
      const { stdout } = await run(process.execPath, [workerd, "test", "--experimental", "-d", `disk=${state}`, config], {
        maxBuffer: 8 * 1024 * 1024, timeout: 20_000,
      });
      const result = stdout.split("\n").find((line) => line.startsWith("D1_RESULT "));
      if (!result) throw new Error("No result from the headless D1 runtime.");
      return JSON.parse(result.slice("D1_RESULT ".length));
    } catch (error) {
      const failure = error as Error & { stderr?: string };
      throw new Error(failure.stderr?.trim() || failure.message);
    }
  }

  // The processes share the same temporary config and disk. Serialize invocations,
  // while executing the same prepared statements and bindings inside workerd.
  let pending: Promise<unknown> = Promise.resolve();
  function enqueue<T>(payload: { batch: Statement[] } | { parallel: Statement[][] }) {
    const execution = pending.then(() => workerdCall<T>(payload));
    pending = execution.catch(() => undefined);
    return execution;
  }
  const batch = (statements: Statement[]) => enqueue<BatchResult>({ batch: statements });
  const execute: Execute = async (statements) =>
    (await batch(statements.map((sql) => ({ sql, params: [] })))).map((result) => result.results);

  function prepare(sql: string, params: SqlValue[] = []) {
    const statement = { sql, params };
    return {
      ...statement,
      bind: (...args: SqlValue[]) => prepare(sql, args),
      all: async () => (await batch([statement]))[0],
      first: async () => (await batch([statement]))[0].results[0] ?? null,
    };
  }
  // The Node proxy serializes file access. Parallel groups below execute concurrently in one workerd instance.
  const db = { prepare, batch } as unknown as D1Database;

  return {
    execute, db,
    parallelBatches: (statements: D1PreparedStatement[][]) => enqueue<ParallelResult[]>({
      parallel: statements as unknown as Statement[][],
    }),
    async migrate() {
      // The checked-in migration uses semicolons only as statement terminators.
      const files = (await readdir("migrations")).filter((name) => name.endsWith(".sql")).sort();
      for (const name of files) {
        const sql = await readFile(join("migrations", name), "utf8");
        await execute(sql.split(";").map((statement) => statement.trim()).filter(Boolean));
      }
    },
    async close() { await rm(directory, { recursive: true, force: true }); },
  };
}
