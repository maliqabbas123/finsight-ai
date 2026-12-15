import { isDeepStrictEqual } from "node:util";
import { databaseRows, rowKey, validateRelease } from "./ledger-integrity.ts";
import { ledgerSchema, ledgerTables, primaryKeys } from "./ledger-schema.ts";
import type { LedgerTable, SqlRow, SqlValue } from "./ledger-schema.ts";

// Each result array corresponds to one statement. Only fixed schema identifiers
// and safely encoded, validated fixture values are passed as SQL.
export type Execute = (statements: string[]) => Promise<SqlRow[][]>;

function sqlValue(value: SqlValue): string {
  if (value === null) return "NULL";
  return typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`;
}

const indexQuery = "SELECT version, digest, status FROM demo_dataset WHERE id = 1";
const columnsFor = (table: LedgerTable) => Object.keys(ledgerSchema.shape[table].element.shape)
  .filter((key) => key !== "face_pence");

type Release = ReturnType<typeof validateRelease>;

function makeInserts(rowsByTable: ReturnType<typeof databaseRows>) {
  const statements: string[] = [];
  for (const table of ledgerTables) {
    const rows = rowsByTable[table];
    const columns = columnsFor(table);
    const conflictColumns = primaryKeys[table].join(", ");
    for (let start = 0; start < rows.length; start += 40) {
      const values = rows.slice(start, start + 40)
        .map((row) => `(${columns.map((column) => sqlValue(row[column])).join(", ")})`);
      statements.push(`INSERT INTO ${table} (${columns.join(", ")}) VALUES ${values.join(", ")} ON CONFLICT (${conflictColumns}) DO NOTHING`);
    }
  }
  return statements;
}

async function checkRows(execute: Execute, expected: ReturnType<typeof databaseRows>, mode: "empty" | "partial" | "complete") {
  // Projection order is shared for the source and SQLite rows. Row order is irrelevant.
  const actual = await execute(ledgerTables.map((table) => `SELECT ${columnsFor(table).join(", ")} FROM ${table}`));
  for (const [index, table] of ledgerTables.entries()) {
    const rows = actual[index];
    const columns = columnsFor(table);
    if (mode === "empty" && rows.length) throw new Error(`Unmanaged ledger data in ${table}. Use a fresh local D1 database.`);
    if (mode === "complete" && rows.length !== expected[table].length) {
      throw new Error(`${table}: expected ${expected[table].length} rows, got ${rows.length}.`);
    }
    const byKey = new Map(expected[table].map((row) => [rowKey(table, row), row]));
    for (const row of rows) {
      const key = rowKey(table, row);
      const expectedRow = byKey.get(key);
      if (!expectedRow || columns.some((column) => row[column] !== expectedRow[column])) {
        throw new Error(`${table}: stored row ${key} conflicts with the approved source snapshot.`);
      }
    }
  }
}

export const databaseControlQuery = `SELECT
  COALESCE((SELECT SUM(net_pence) FROM invoice_line_items), 0) AS revenue_pence,
  COALESCE((SELECT SUM(amount_pence) FROM expenses), 0) AS expense_pence,
  COALESCE((SELECT SUM(amount_pence) FROM payments), 0) AS received_pence,
  COALESCE((SELECT SUM(amount_pence) FROM payment_allocations), 0) AS allocated_pence,
  COALESCE((SELECT SUM(budget_pence) FROM monthly_revenue_budgets), 0) AS budget_revenue_pence,
  COALESCE((SELECT SUM(budget_pence) FROM monthly_expense_budgets), 0) AS budget_expense_pence`;

async function reconcile(execute: Execute, release: Release) {
  const [control, foreignKeys, invoiceViolations, paymentViolations] = await execute([
    databaseControlQuery,
    "PRAGMA foreign_key_check",
    `WITH lines AS (
      SELECT invoice_id, SUM(net_pence) AS face_pence FROM invoice_line_items GROUP BY invoice_id
    ), paid AS (
      SELECT invoice_id, SUM(amount_pence) AS paid_pence FROM payment_allocations GROUP BY invoice_id
    )
    SELECT i.id FROM sales_invoices i LEFT JOIN lines l ON l.invoice_id = i.id
    LEFT JOIN paid p ON p.invoice_id = i.id
    WHERE l.face_pence IS NULL OR COALESCE(p.paid_pence, 0) > l.face_pence`,
    `SELECT p.id FROM payments p LEFT JOIN payment_allocations a ON a.payment_id = p.id
      GROUP BY p.id HAVING COALESCE(SUM(a.amount_pence), 0) <> p.amount_pence`,
  ]);
  if (foreignKeys.length || invoiceViolations.length || paymentViolations.length) {
    throw new Error("Local D1 contains foreign-key, invoice balance or receipt allocation violations.");
  }
  if (!isDeepStrictEqual(control[0], release.manifest.totals)) {
    throw new Error("Local D1 aggregate control totals differ from the manifest.");
  }
  await checkRows(execute, databaseRows(release.source.ledger), "complete");
}

function verifyIdentity(row: SqlRow, release: Release) {
  if (row.digest !== release.manifest.digest || row.version !== release.manifest.version) {
    throw new Error("Local D1 holds a different snapshot. Use a fresh local database or intentionally reset the demo ledger.");
  }
}

export async function loadLedger(execute: Execute, source: unknown, manifest: unknown) {
  const release = validateRelease(source, manifest);
  const rows = databaseRows(release.source.ledger);
  const [[existing]] = await execute([indexQuery]);
  if (existing) verifyIdentity(existing, release);
  if (existing?.status === "ready") {
    await reconcile(execute, release);
    return { status: "unchanged" as const, manifest: release.manifest };
  }

  await checkRows(execute, rows, existing ? "partial" : "empty");
  if (!existing) {
    const { version, digest, coverageStart, coverageEnd, reportingDate } = release.manifest;
    const values = [version, digest, coverageStart, coverageEnd, reportingDate].map(sqlValue);
    await execute([
      `INSERT INTO demo_dataset (id, version, digest, coverage_start, coverage_end, reporting_date, status)
        VALUES (1, ${values.join(", ")}, 'loading')`,
    ]);
  }
  await execute(makeInserts(rows));
  await reconcile(execute, release);
  const [[ready]] = await execute([
    `UPDATE demo_dataset SET status = 'ready'
      WHERE id = 1 AND status = 'loading' AND digest = ${sqlValue(release.manifest.digest)}
      RETURNING status`,
  ]);
  if (ready?.status !== "ready") throw new Error("Local snapshot could not be published.");
  return { status: existing ? "resumed" as const : "imported" as const, manifest: release.manifest };
}

export async function verifyLedger(execute: Execute, source: unknown, manifest: unknown) {
  const release = validateRelease(source, manifest);
  const [[existing]] = await execute([indexQuery]);
  if (existing?.status !== "ready") throw new Error("Local D1 has no ready ledger snapshot.");
  verifyIdentity(existing, release);
  await reconcile(execute, release);
  return { status: "verified" as const, manifest: release.manifest };
}
