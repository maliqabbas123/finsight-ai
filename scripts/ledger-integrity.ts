import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { expenseCategories, ledgerTables, months, primaryKeys, serviceLines, sourceSchema } from "./ledger-schema.ts";
import type { Ledger, LedgerSource, LedgerTable, SqlRow } from "./ledger-schema.ts";

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function rowKey(table: LedgerTable, row: SqlRow): string {
  return JSON.stringify(primaryKeys[table].map((key) => row[key]));
}

function index<T>(rows: T[], key: (row: T) => string, context: string): Map<string, T> {
  const result = new Map<string, T>();
  for (const row of rows) {
    const value = key(row);
    if (result.has(value)) throw new Error(`${context}: duplicate key ${value}.`);
    result.set(value, row);
  }
  return result;
}

function lookup<T>(rows: Map<string, T>, id: string, context: string): T {
  const row = rows.get(id);
  if (!row) throw new Error(`${context}: unknown reference ${id}.`);
  return row;
}

export function addPence(previous: number, amount: number): number {
  const sum = previous + amount;
  if (!Number.isSafeInteger(sum)) throw new Error("Ledger total exceeds the safe integer range for pence.");
  return sum;
}

function accumulate(totals: Map<string, number>, key: string, amount: number) {
  totals.set(key, addPence(totals.get(key) ?? 0, amount));
}

function validateDimensions(rows: Ledger["service_lines"], expected: typeof serviceLines | typeof expenseCategories, name: string) {
  const codes = index(rows, (row) => row.code, `${name}.code`);
  if (rows.length !== expected.length || expected.some(([code]) => !codes.has(code))) {
    throw new Error(`${name}: expected the approved dimension codes.`);
  }
}

export function validateSource(input: unknown): LedgerSource {
  const result = sourceSchema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error(`Invalid source at ${issue.path.join(".") || "root"}: ${issue.message}`);
  }
  const source = result.data;
  const ledger = source.ledger;
  for (const table of ledgerTables) {
    const rows: SqlRow[] = ledger[table];
    index(rows, (row) => rowKey(table, row), table);
    rows.sort((left, right) => {
      const a = rowKey(table, left);
      const b = rowKey(table, right);
      return a < b ? -1 : a > b ? 1 : 0;
    });
  }
  validateDimensions(ledger.service_lines, serviceLines, "service_lines");
  validateDimensions(ledger.expense_categories, expenseCategories, "expense_categories");
  index(ledger.customers, (row) => row.reference, "customers.reference");
  index(ledger.sales_invoices, (row) => row.invoice_number, "sales_invoices.invoice_number");
  index(ledger.payments, (row) => row.reference, "payments.reference");
  index(ledger.expenses, (row) => row.reference, "expenses.reference");
  const customers = index(ledger.customers, (row) => row.id, "customers");
  const services = index(ledger.service_lines, (row) => row.id, "service_lines");
  const categories = index(ledger.expense_categories, (row) => row.id, "expense_categories");
  const invoices = index(ledger.sales_invoices, (row) => row.id, "sales_invoices");
  const payments = index(ledger.payments, (row) => row.id, "payments");

  const lines = new Map<string, number[]>();
  const faceValues = new Map<string, number>();
  for (const line of ledger.invoice_line_items) {
    lookup(invoices, line.invoice_id, "invoice_line_items.invoice_id");
    lookup(services, line.service_line_id, "invoice_line_items.service_line_id");
    const numbers = lines.get(line.invoice_id) ?? [];
    numbers.push(line.line_no);
    lines.set(line.invoice_id, numbers);
    accumulate(faceValues, line.invoice_id, line.net_pence);
  }

  const allocatedByReceipt = new Map<string, number>();
  const allocatedByInvoice = new Map<string, number>();
  for (const allocation of ledger.payment_allocations) {
    const invoice = lookup(invoices, allocation.invoice_id, "payment_allocations.invoice_id");
    const payment = lookup(payments, allocation.payment_id, "payment_allocations.payment_id");
    if (invoice.customer_id !== payment.customer_id || payment.received_on < invoice.issued_on) {
      throw new Error(`Allocation ${payment.id}/${invoice.id}: receipt must match the invoice customer and follow or coincide with issue.`);
    }
    accumulate(allocatedByReceipt, payment.id, allocation.amount_pence);
    accumulate(allocatedByInvoice, invoice.id, allocation.amount_pence);
  }

  for (const invoice of ledger.sales_invoices) {
    lookup(customers, invoice.customer_id, "sales_invoices.customer_id");
    if (invoice.due_on < invoice.issued_on) throw new Error(`Invoice ${invoice.id}: due date precedes issue.`);
    const numbers = lines.get(invoice.id)?.sort((a, b) => a - b);
    if (!numbers?.length || numbers.some((number, i) => number !== i + 1) || faceValues.get(invoice.id) !== invoice.face_pence) {
      throw new Error(`Invoice ${invoice.id}: line numbers or face amount do not reconcile.`);
    }
    if ((allocatedByInvoice.get(invoice.id) ?? 0) > invoice.face_pence) {
      throw new Error(`Invoice ${invoice.id}: allocations exceed the face amount.`);
    }
  }

  for (const payment of ledger.payments) {
    lookup(customers, payment.customer_id, "payments.customer_id");
    if (allocatedByReceipt.get(payment.id) !== payment.amount_pence) {
      throw new Error(`Payment ${payment.id}: allocations do not reconcile to the receipt.`);
    }
  }

  for (const expense of ledger.expenses) lookup(categories, expense.category_id, "expenses.category_id");
  for (const row of ledger.monthly_revenue_budgets) lookup(services, row.service_line_id, "monthly_revenue_budgets.service_line_id");
  for (const row of ledger.monthly_expense_budgets) lookup(categories, row.category_id, "monthly_expense_budgets.category_id");
  if (ledger.monthly_revenue_budgets.length !== months.length * services.size ||
      ledger.monthly_expense_budgets.length !== months.length * categories.size) {
    throw new Error("Budgets must contain one row for every covered month and dimension, including planned zeroes.");
  }
  return source;
}

export function databaseRows(ledger: Ledger): Record<LedgerTable, SqlRow[]> {
  return {
    ...ledger,
    sales_invoices: ledger.sales_invoices.map(({ id, invoice_number, customer_id, issued_on, due_on }) =>
      ({ id, invoice_number, customer_id, issued_on, due_on })),
  };
}

export function controlTotals(ledger: Ledger) {
  const totals = {
    revenue_pence: 0, expense_pence: 0, received_pence: 0, allocated_pence: 0,
    budget_revenue_pence: 0, budget_expense_pence: 0,
  };
  const monthly = new Map(months.map((month) => [month, { ...totals }]));
  const annual = { "2025": { ...totals }, "2026": { ...totals } };
  function add(date: string, field: keyof typeof totals, amount: number) {
    const period = lookup(monthly, `${date.slice(0, 7)}-01`, "control totals");
    const year = date.startsWith("2025") ? annual["2025"] : annual["2026"];
    for (const scope of [totals, period, year]) scope[field] = addPence(scope[field], amount);
  }

  for (const row of ledger.sales_invoices) add(row.issued_on, "revenue_pence", row.face_pence);
  for (const row of ledger.expenses) add(row.recognized_on, "expense_pence", row.amount_pence);
  for (const row of ledger.payments) add(row.received_on, "received_pence", row.amount_pence);
  const receipts = new Map(ledger.payments.map((row) => [row.id, row.received_on]));
  for (const row of ledger.payment_allocations) add(lookup(receipts, row.payment_id, "control totals"), "allocated_pence", row.amount_pence);
  for (const row of ledger.monthly_revenue_budgets) add(row.month_start, "budget_revenue_pence", row.budget_pence);
  for (const row of ledger.monthly_expense_budgets) add(row.month_start, "budget_expense_pence", row.budget_pence);
  const counts = Object.fromEntries(ledgerTables.map((table) => [table, ledger[table].length]));
  return { counts, totals, annual, monthly: Object.fromEntries(monthly) };
}

export function buildManifest(source: LedgerSource) {
  return { ...source.metadata, digest: sha256(JSON.stringify(source)), ...controlTotals(source.ledger) };
}

export function validateRelease(input: unknown, expectedManifest: unknown) {
  const source = validateSource(input);
  const manifest = buildManifest(source);
  if (!isDeepStrictEqual(manifest, expectedManifest)) throw new Error("Source snapshot digest or control totals differ from the release manifest.");
  return { source, manifest };
}
