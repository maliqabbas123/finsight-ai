import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Execute } from "../../scripts/import-ledger.ts";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const workerd = join(dirname(require.resolve("workerd/package.json")), "bin", "workerd");

export async function createLocalD1() {
  const directory = await mkdtemp(join(tmpdir(), "finsight-d1-"));
  const state = join(directory, "state");
  const config = join(directory, "runtime.capnp");
  await mkdir(state);
  await copyFile("tests/d1/runtime.capnp", config);
  await copyFile("tests/d1/test.worker.js", join(directory, "test.worker.js"));

  const execute: Execute = async (statements) => {
    await writeFile(join(directory, "statements.json"), JSON.stringify(statements));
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
  };

  return {
    execute,
    async migrate() {
      // The checked-in migration uses semicolons only as statement terminators.
      const sql = await readFile("migrations/0001_demo_ledger.sql", "utf8");
      await execute(sql.split(";").map((statement) => statement.trim()).filter(Boolean));
    },
    async close() { await rm(directory, { recursive: true, force: true }); },
  };
}
