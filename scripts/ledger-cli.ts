import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { loadLedger, verifyLedger } from "./import-ledger.ts";
import type { Execute } from "./import-ledger.ts";
import { validateRelease } from "./ledger-integrity.ts";
import { ledgerTables } from "./ledger-schema.ts";
import type { SqlRow } from "./ledger-schema.ts";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const wrangler = join(dirname(require.resolve("wrangler/package.json")), "bin", "wrangler.js");

function makeExecute(config?: string): Execute {
  const database = config ? ["--remote", "--config", config] : ["--local"];
  return async (statements) => {
    const temp = await mkdtemp(join(tmpdir(), "finsight-import-"));
    try {
      const sql = join(temp, "ledger.sql");
      await writeFile(sql, statements.map((statement) => `${statement};`).join("\n"));
      const log = join(".wrangler", "logs");
      await mkdir(log, { recursive: true });
      const { stdout } = await run(process.execPath, [wrangler, "d1", "execute", "DB", ...database, "--json", "--file", sql], {
        env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_LOG_PATH: log },
        maxBuffer: 8 * 1024 * 1024,
        timeout: 90_000,
      });
      const responses: Array<{ success: boolean; results: SqlRow[] }> = JSON.parse(stdout);
      if (!Array.isArray(responses) || responses.length !== statements.length || responses.some((result) => !result.success)) {
        throw new Error("Wrangler returned an unexpected D1 response.");
      }
      return responses.map((result) => result.results);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  };
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const remote = args[0] === "--remote";
  const config = remote && args[1] === "--config" && args[2] && !args[2].startsWith("-") ? args[2] : undefined;
  const [argument, ...extra] = remote ? args.slice(3) : args;
  if (extra.length || !["import", "verify", "reset"].includes(command) || (remote && !config) ||
      (command === "reset" ? remote || argument !== "--confirm" : argument?.startsWith("-"))) {
    throw new Error("Usage: node scripts/ledger-cli.ts import|verify [--remote --config PATH] [source-directory] or reset --confirm.");
  }
  const execute = makeExecute(config);
  const directory = command === "reset" ? "data/demo" : argument ?? "data/demo";
  const source: unknown = JSON.parse(await readFile(join(directory, "ledger.json"), "utf8"));
  const manifest: unknown = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
  if (command === "reset") {
    validateRelease(source, manifest);
    await execute(["DELETE FROM demo_dataset", ...[...ledgerTables].reverse().map((table) => `DELETE FROM ${table}`)]);
  }
  const result = await (command === "verify" ? verifyLedger : loadLedger)(execute, source, manifest);
  console.log(JSON.stringify({
    status: result.status, digest: result.manifest.digest, counts: result.manifest.counts,
    totals: result.manifest.totals, annual: result.manifest.annual,
    reportingDate: result.manifest.reportingDate,
  }, null, 2));
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    const failure = error as Error & { stderr?: string };
    console.error(`Ledger: ${failure.stderr?.trim() || failure.message}`);
    process.exitCode = 1;
  }
}
