import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateSource } from "../scripts/generate.ts";
import { buildManifest, validateRelease, validateSource } from "../scripts/ledger-integrity.ts";
import { months } from "../scripts/ledger-schema.ts";
import { demo } from "../src/shared/demo.ts";

const source = generateSource();
const manifest = buildManifest(source);
const fixture = () => structuredClone(source);

describe("synthetic release", () => {
  it("reproduces the checked-in source and manifest from the fixed seed", () => {
    const copy = generateSource();
    expect(copy).toEqual(source);
    expect(`${JSON.stringify(copy, null, 2)}\n`).toBe(readFileSync("data/demo/ledger.json", "utf8"));
    expect(`${JSON.stringify(buildManifest(copy), null, 2)}\n`).toBe(readFileSync("data/demo/manifest.json", "utf8"));
  });

  it("normalizes keys and whitespace without changing the release digest", () => {
    const copy = fixture();
    copy.ledger.customers.reverse();
    copy.ledger.customers[0].reference = ` ${copy.ledger.customers[0].reference.toLowerCase()} `;
    copy.ledger.customers[0].name += " ";
    expect(validateRelease(copy, manifest).source).toEqual(source);
    expect(() => validateRelease(source, { ...manifest, digest: "0".repeat(64) })).toThrow(/digest or control totals/);
  });

  it("covers every month and dimension in GBP, with explicit zero budgets", () => {
    expect(source.metadata).toMatchObject(demo);
    expect(manifest.counts.customers).toBe(20);
    expect(Object.keys(manifest.monthly)).toEqual(months);
    for (const month of months) {
      expect(manifest.monthly[month].revenue_pence).toBeGreaterThan(0);
      expect(manifest.monthly[month].expense_pence).toBeGreaterThan(0);
    }
    expect(source.ledger.monthly_revenue_budgets).toHaveLength(24 * 4);
    expect(source.ledger.monthly_expense_budgets).toHaveLength(24 * 6);
    expect(source.ledger.monthly_expense_budgets.some((row) => row.budget_pence === 0)).toBe(true);
  });

  it("builds reconcilable seasonal, concentration and profitability scenarios", () => {
    const { annual, monthly, totals } = manifest;
    const for2025 = annual["2025"];
    const for2026 = annual["2026"];
    const profit = (year: typeof for2025) => year.revenue_pence - year.expense_pence;
    expect(profit(for2026)).toBeLessThan(profit(for2025));
    expect(for2026.revenue_pence).toBeLessThan(for2025.revenue_pence);
    expect(for2026.expense_pence).toBeGreaterThan(for2025.expense_pence);
    expect(for2026.expense_pence).toBeGreaterThan(for2026.budget_expense_pence);
    expect(monthly["2026-09-01"].revenue_pence).toBeGreaterThan(monthly["2026-08-01"].revenue_pence);
    expect(monthly["2026-10-01"].expense_pence).toBeGreaterThan(monthly["2026-06-01"].expense_pence);

    const { sales_invoices: invoices, invoice_line_items: lines, expenses } = source.ledger;
    const inYear = (year: string, id: string) => id.startsWith(`inv-${year}`);
    const lead = invoices.filter((row) => row.customer_id === "cust-01").reduce((sum, row) => sum + row.face_pence, 0);
    expect(lead / totals.revenue_pence).toBeGreaterThan(0.25);
    const consulting = (year: string) => lines
      .filter((line) => line.service_line_id === "consulting" && inYear(year, line.invoice_id))
      .reduce((sum, line) => sum + line.net_pence, 0);
    const contractors = (year: string) => expenses
      .filter((expense) => expense.category_id === "contractors" && expense.recognized_on.startsWith(year))
      .reduce((sum, expense) => sum + expense.amount_pence, 0);
    expect(consulting("2026")).toBeLessThan(consulting("2025"));
    expect(contractors("2026")).toBeGreaterThan(contractors("2025"));
    expect(expenses.some((row) => row.label === "Autumn client showcase")).toBe(true);
  });

  it("allocates consolidated receipts and leaves realistic partial balances", () => {
    const { sales_invoices: invoices, payment_allocations: allocations } = source.ledger;
    const byInvoice = new Map<string, number>();
    const byReceipt = new Map<string, number>();
    for (const allocation of allocations) {
      byInvoice.set(allocation.invoice_id, (byInvoice.get(allocation.invoice_id) ?? 0) + allocation.amount_pence);
      byReceipt.set(allocation.payment_id, (byReceipt.get(allocation.payment_id) ?? 0) + 1);
    }
    const aging = new Set<string>();
    let partial = 0;
    for (const invoice of invoices) {
      const paid = byInvoice.get(invoice.id) ?? 0;
      if (paid === invoice.face_pence) continue;
      if (paid > 0) partial += 1;
      const days = (Date.parse(demo.reportingDate) - Date.parse(invoice.due_on)) / 86_400_000;
      aging.add(days <= 0 ? "current" : days <= 30 ? "1–30" : days <= 60 ? "31–60" : days <= 90 ? "61–90" : "91+");
    }
    expect(aging).toEqual(new Set(["current", "1–30", "31–60", "61–90", "91+"]));
    expect(partial).toBeGreaterThan(0);
    expect([...byReceipt.values()]).toContain(2);
    expect(manifest.totals.received_pence).toBe(manifest.totals.allocated_pence);
  });
});

describe("source rejection", () => {
  it("rejects duplicate keys after normalization and duplicate business references", () => {
    const copy = fixture();
    const first = copy.ledger.customers[0];
    copy.ledger.customers.push({ ...first, id: first.id.toUpperCase() });
    expect(() => validateSource(copy)).toThrow(/customers: duplicate key/);
    copy.ledger.customers.at(-1)!.id = "cust-duplicate";
    expect(() => validateSource(copy)).toThrow(/customers.reference: duplicate key/);
  });

  it("rejects invalid dates, amounts, references and missing budgets", () => {
    const copy = fixture();
    const expense = copy.ledger.expenses[0];
    expect(() => validateSource({ ...copy, ledger: {
      ...copy.ledger, expenses: [{ ...expense, amount_pence: "100" }],
    } })).toThrow(/amount_pence/);
    expense.amount_pence = 1.5;
    expect(() => validateSource(copy)).toThrow(/amount_pence/);
    expense.amount_pence = -1;
    expect(() => validateSource(copy)).toThrow(/amount_pence/);
    expense.amount_pence = 100;
    expense.recognized_on = "2025-02-30";
    expect(() => validateSource(copy)).toThrow(/recognized_on/);
    expense.recognized_on = "2027-01-01";
    expect(() => validateSource(copy)).toThrow(/coverage/);
    expense.recognized_on = demo.coverageStart;
    expense.category_id = "not-a-category";
    expect(() => validateSource(copy)).toThrow(/unknown reference/);
    expense.category_id = "administration";
    copy.ledger.monthly_expense_budgets.pop();
    expect(() => validateSource(copy)).toThrow(/every covered month/);
  });

  it("rejects mismatched invoice totals, receipt allocations and overpayment", () => {
    const copy = fixture();
    copy.ledger.sales_invoices[0].face_pence += 1;
    expect(() => validateSource(copy)).toThrow(/face amount do not reconcile/);

    const unallocated = fixture();
    unallocated.ledger.payments[0].amount_pence += 1;
    expect(() => validateSource(unallocated)).toThrow(/allocations do not reconcile/);

    const excessive = fixture();
    const allocation = excessive.ledger.payment_allocations[0];
    const invoice = excessive.ledger.sales_invoices.find((row) => row.id === allocation.invoice_id)!;
    allocation.amount_pence += invoice.face_pence;
    excessive.ledger.payments.find((row) => row.id === allocation.payment_id)!.amount_pence += invoice.face_pence;
    expect(() => validateSource(excessive)).toThrow(/exceed the face amount/);
  });

  it("rejects receipts for a different customer or before invoice issue", () => {
    const copy = fixture();
    const payment = copy.ledger.payments.find((row) => row.id === copy.ledger.payment_allocations[0].payment_id)!;
    const originalCustomer = payment.customer_id;
    payment.customer_id = originalCustomer === "cust-01" ? "cust-02" : "cust-01";
    expect(() => validateSource(copy)).toThrow(/match the invoice customer/);
    payment.customer_id = originalCustomer;
    const later = copy.ledger.payments.find((row) => row.received_on > "2026-01-01")!;
    later.received_on = "2025-01-01";
    expect(() => validateSource(copy)).toThrow(/follow or coincide with issue/);
  });
});
