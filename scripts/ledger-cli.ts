import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { loadLedger, verifyLedger } from "./import-ledger.ts";
import type { Execute } from "./import-ledger.ts";
import { validateRelease } from "./ledger-integrity.ts";
import { ledgerTables } from "./ledger-schema.ts";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const wrangler = join(dirname(require.resolve("wrangler/package.json")), "bin", "wrangler.js");

const maxRemoteStatements = 10;
// Leave room for the other arguments and quoting on systems with shorter command lines.
const maxRemoteSqlBytes = 24_000;
const queryResult = z.object({
  success: z.literal(true),
  results: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))),
  finalBookmark: z.never().optional(),
});

async function runWrangler(args: string[]) {
  const log = join(".wrangler", "logs");
  await mkdir(log, { recursive: true });
  return run(process.execPath, [wrangler, "d1", "execute", "DB", ...args], {
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_LOG_PATH: log },
    maxBuffer: 8 * 1024 * 1024,
    timeout: 90_000,
  });
}

function parseQueryResults(stdout: string, count: number, offset: number) {
  let responses: unknown;
  try {
    responses = JSON.parse(stdout);
  } catch {
    throw new Error(`Wrangler returned invalid D1 query JSON for statements ${offset + 1}–${offset + count}.`);
  }
  if (!Array.isArray(responses) || responses.length !== count) {
    throw new Error(`Wrangler did not return one D1 query result per statement for statements ${offset + 1}–${offset + count}.`);
  }
  return responses.map((response, index) => {
    if (response?.success === false) throw new Error(`D1 query failed for statement ${offset + index + 1}.`);
    const parsed = queryResult.safeParse(response);
    if (!parsed.success) throw new Error(`Wrangler returned an invalid D1 query result for statement ${offset + index + 1}.`);
    return parsed.data.results;
  });
}

function remoteBatches(statements: string[]) {
  const batches: string[][] = [];
  let batch: string[] = [];
  let batchBytes = 0;
  for (const [index, statement] of statements.entries()) {
    const statementBytes = Buffer.byteLength(statement) + 2;
    if (statementBytes > maxRemoteSqlBytes) throw new Error(`D1 statement ${index + 1} exceeds the remote SQL batch size.`);
    if (batch.length === maxRemoteStatements || batchBytes + statementBytes > maxRemoteSqlBytes) {
      batches.push(batch);
      batch = [];
      batchBytes = 0;
    }
    batch.push(statement);
    batchBytes += statementBytes;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

const sqlText = (statements: string[]) => statements.map((statement) => `${statement};`).join("\n");

export function makeExecute(config?: string, wranglerQuery: (args: string[]) => Promise<{ stdout: string }> = runWrangler): Execute {
  return async (statements) => {
    if (!statements.length) return [];
    if (config) {
      const rows: Awaited<ReturnType<Execute>> = [];
      for (const batch of remoteBatches(statements)) {
        // Remote --file calls the bulk import endpoint, which returns import statistics.
        const { stdout } = await wranglerQuery(["--remote", "--config", config, "--json", "--command", sqlText(batch)]);
        rows.push(...parseQueryResults(stdout, batch.length, rows.length));
      }
      return rows;
    }

    const temp = await mkdtemp(join(tmpdir(), "finsight-import-"));
    try {
      const sql = join(temp, "ledger.sql");
      await writeFile(sql, sqlText(statements));
      const { stdout } = await wranglerQuery(["--local", "--json", "--file", sql]);
      return parseQueryResults(stdout, statements.length, 0);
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
