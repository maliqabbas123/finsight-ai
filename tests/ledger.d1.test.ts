import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadLedger, verifyLedger } from "../scripts/import-ledger.ts";
import { makeExecute } from "../scripts/ledger-cli.ts";
import { validateRelease } from "../scripts/ledger-integrity.ts";
import { createLocalD1 } from "./d1/runtime.ts";

const source = JSON.parse(readFileSync("data/demo/ledger.json", "utf8"));
const manifest = JSON.parse(readFileSync("data/demo/manifest.json", "utf8"));
const release = validateRelease(source, manifest);
let local: Awaited<ReturnType<typeof createLocalD1>>;
beforeEach(async () => {
  local = await createLocalD1();
  await local.migrate();
});
afterEach(async () => { await local?.close(); });

it("loads and reconciles the real local D1 ledger, then verifies a write-free repeat import", async () => {
  await expect(verifyLedger(local.execute, source, manifest)).rejects.toThrow(/no ready/);
  const first = await loadLedger(local.execute, source, manifest);
  expect(first.status).toBe("imported");
  expect((await verifyLedger(local.execute, source, manifest)).status).toBe("verified");
  const repeat = await loadLedger((sql) => {
    expect(sql.every((statement) => /^(SELECT|WITH|PRAGMA)\b/.test(statement))).toBe(true);
    return local.execute(sql);
  }, source, manifest);
  expect(repeat.status).toBe("unchanged");
  expect(repeat.manifest).toEqual(first.manifest);

  const [comparisons, aging] = await local.execute([
    `SELECT substr(i.issued_on, 1, 4) AS year, SUM(l.net_pence) AS revenue FROM sales_invoices i
       JOIN invoice_line_items l ON l.invoice_id = i.id GROUP BY 1 ORDER BY 1`,
    `WITH face AS (SELECT invoice_id, SUM(net_pence) AS total FROM invoice_line_items GROUP BY invoice_id),
      paid AS (SELECT invoice_id, SUM(a.amount_pence) AS paid FROM payment_allocations a
               JOIN payments p ON a.payment_id = p.id WHERE p.received_on <= '2026-12-31' GROUP BY invoice_id),
      balances AS (SELECT julianday('2026-12-31') - julianday(i.due_on) AS days, f.total - COALESCE(p.paid, 0) AS balance
        FROM sales_invoices i JOIN face f ON f.invoice_id = i.id LEFT JOIN paid p ON p.invoice_id = i.id
        WHERE i.issued_on <= '2026-12-31')
      SELECT CASE WHEN days <= 0 THEN 0 WHEN days <= 30 THEN 1 WHEN days <= 60 THEN 2 WHEN days <= 90 THEN 3 ELSE 4 END AS bucket,
      COUNT(*) AS invoices, SUM(balance) AS balance_pence FROM balances WHERE balance > 0 GROUP BY 1 ORDER BY 1`,
  ]);
  expect(comparisons).toEqual([
    { year: "2025", revenue: release.manifest.annual["2025"].revenue_pence },
    { year: "2026", revenue: release.manifest.annual["2026"].revenue_pence },
  ]);
  expect(aging.map((row) => row.bucket)).toEqual([0, 1, 2, 3, 4]);
  expect(aging.reduce((total, row) => total + Number(row.balance_pence), 0))
    .toBe(release.manifest.totals.revenue_pence - release.manifest.totals.allocated_pence);
});

it("rejects invalid inputs without writes and resumes a real partially loaded database", async () => {
  const invalid = structuredClone(source);
  invalid.ledger.payments[0].amount_pence += 1;
  await expect(loadLedger(() => { throw new Error("Validation ran after database access."); }, invalid, manifest))
    .rejects.toThrow(/allocations do not reconcile/);
  await expect(loadLedger(async (statements) => {
    if (statements[0].startsWith("INSERT INTO customers")) {
      await local.execute([statements[0]]);
      throw new Error("Simulated interruption after a committed customer batch.");
    }
    return local.execute(statements);
  }, source, manifest)).rejects.toThrow(/interruption/);

  const [prefix, state] = await local.execute(["SELECT COUNT(*) AS count FROM customers", "SELECT status FROM demo_dataset"]);
  expect(prefix).toEqual([{ count: 20 }]);
  expect(state).toEqual([{ status: "loading" }]);
  await expect(verifyLedger(local.execute, source, manifest)).rejects.toThrow(/no ready/);
  await local.execute(["UPDATE customers SET name = 'Conflicting local row' WHERE id = 'cust-01'"]);
  await expect(loadLedger(local.execute, source, manifest)).rejects.toThrow(/conflicts with/);
  const customer = release.source.ledger.customers[0];
  await local.execute([`UPDATE customers SET name = '${customer.name.replaceAll("'", "''")}' WHERE id = '${customer.id}'`]);
  expect((await loadLedger(local.execute, source, manifest)).status).toBe("resumed");
  expect((await verifyLedger(local.execute, source, manifest)).status).toBe("verified");
});

it("resumes and reconciles ordered remote query batches using mocked Wrangler against local D1", async () => {
  let interrupt = true;
  const observed: string[] = [];
  const execute = makeExecute("test-wrangler.jsonc", async (args) => {
    expect(args.slice(0, -1)).toEqual(["--remote", "--config", "test-wrangler.jsonc", "--json", "--command"]);
    const statements = args.at(-1)!.slice(0, -1).split(";\n");
    observed.push(...statements);
    const results = await local.execute(statements);
    if (interrupt && statements[0].startsWith("INSERT INTO customers")) {
      throw new Error("Simulated interruption after a remote write batch committed.");
    }
    return { stdout: JSON.stringify(results.map((rows) => ({ success: true, results: rows }))) };
  });

  await expect(loadLedger(execute, source, manifest)).rejects.toThrow(/remote write batch committed/);
  expect(await local.execute(["SELECT status FROM demo_dataset", "SELECT count(*) AS count FROM customers"]))
    .toEqual([[{ status: "loading" }], [{ count: 20 }]]);
  await expect(verifyLedger(execute, source, manifest)).rejects.toThrow(/no ready/);

  interrupt = false;
  expect((await loadLedger(execute, source, manifest)).status).toBe("resumed");
  observed.length = 0;
  expect((await verifyLedger(execute, source, manifest)).status).toBe("verified");
  expect((await loadLedger(execute, source, manifest)).status).toBe("unchanged");
  expect(observed.every((sql) => /^(SELECT|WITH|PRAGMA)\b/.test(sql))).toBe(true);
});

it("enforces D1 foreign keys, uniqueness, integer pence and valid dates", async () => {
  await local.execute(["INSERT INTO customers VALUES ('cust-01', 'AC-01', 'Fictional Customer')"]);
  await expect(local.execute(["INSERT INTO customers VALUES ('another', 'AC-01', 'Duplicate Reference')"]))
    .rejects.toThrow(/UNIQUE constraint failed/);
  await expect(local.execute(["INSERT INTO sales_invoices VALUES ('inv-01', 'AF-01', 'unknown', '2025-01-01', '2025-01-31')"]))
    .rejects.toThrow(/FOREIGN KEY constraint failed/);
  await expect(local.execute(["INSERT INTO sales_invoices VALUES ('inv-02', 'AF-02', 'cust-01', '2025-02-30', '2025-03-31')"]))
    .rejects.toThrow(/CHECK constraint failed/);
  await expect(local.execute(["INSERT INTO payments VALUES ('pay-01', 'BACS-01', 'cust-01', '2025-01-01', 15.2)"]))
    .rejects.toThrow(/cannot store REAL value in INTEGER/);
  await expect(local.execute(["INSERT INTO payments VALUES ('pay-01', 'BACS-01', 'cust-01', '2025-01-01', 0)"]))
    .rejects.toThrow(/CHECK constraint failed/);
  expect(await local.execute(["SELECT COUNT(*) AS invoices FROM sales_invoices", "SELECT COUNT(*) AS payments FROM payments"]))
    .toEqual([[{ invoices: 0 }], [{ payments: 0 }]]);
});
