import { z } from "zod";
import { demo } from "../src/shared/demo.ts";

export const version = "2026.12-v1";
export const seed = 241_225;

export const serviceLines = [
  ["consulting", "Consulting"],
  ["implementation", "Implementation"],
  ["retainers", "Retainers"],
  ["support", "Support"],
] as const;

export const expenseCategories = [
  ["payroll", "Payroll"],
  ["contractors", "Contractors"],
  ["software", "Software"],
  ["marketing", "Marketing"],
  ["rent", "Rent"],
  ["administration", "Administration"],
] as const;

export const months = Array.from({ length: 24 }, (_, index) =>
  `${2025 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}-01`,
);

const id = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,49}$/);
const reference = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{0,49}$/);
const label = z.string().trim().min(1).max(120).refine((value) => !/\p{Cc}/u.test(value),
  "Labels cannot contain control characters.");
const date = z.string().trim().pipe(z.iso.date());
const coveredDate = date.refine((value) => value >= demo.coverageStart && value <= demo.coverageEnd,
  "Date is outside ledger coverage.");
const month = date.refine((value) => months.includes(value), "Expected a covered calendar month start.");
const pence = z.number().int().positive();
const budget = z.number().int().nonnegative();
const dimension = z.strictObject({ id, code: id, label });

export const ledgerSchema = z.strictObject({
  customers: z.array(z.strictObject({ id, reference, name: label })),
  service_lines: z.array(dimension),
  expense_categories: z.array(dimension),
  sales_invoices: z.array(z.strictObject({
    id, invoice_number: reference, customer_id: id, issued_on: coveredDate, due_on: date, face_pence: pence,
  })),
  invoice_line_items: z.array(z.strictObject({
    invoice_id: id, line_no: z.number().int().min(1).max(100), service_line_id: id, label: label.nullable(), net_pence: pence,
  })),
  payments: z.array(z.strictObject({
    id, reference, customer_id: id, received_on: coveredDate, amount_pence: pence,
  })),
  payment_allocations: z.array(z.strictObject({ payment_id: id, invoice_id: id, amount_pence: pence })),
  expenses: z.array(z.strictObject({
    id, reference, category_id: id, recognized_on: coveredDate, amount_pence: pence, label: label.nullable(),
  })),
  monthly_revenue_budgets: z.array(z.strictObject({ month_start: month, service_line_id: id, budget_pence: budget })),
  monthly_expense_budgets: z.array(z.strictObject({ month_start: month, category_id: id, budget_pence: budget })),
});

export type Ledger = z.infer<typeof ledgerSchema>;
export type LedgerTable = keyof Ledger;
export type SqlValue = string | number | null;
export type SqlRow = Record<string, SqlValue>;

export const primaryKeys = {
  customers: ["id"],
  service_lines: ["id"],
  expense_categories: ["id"],
  sales_invoices: ["id"],
  invoice_line_items: ["invoice_id", "line_no"],
  payments: ["id"],
  payment_allocations: ["payment_id", "invoice_id"],
  expenses: ["id"],
  monthly_revenue_budgets: ["month_start", "service_line_id"],
  monthly_expense_budgets: ["month_start", "category_id"],
} satisfies Record<LedgerTable, string[]>;

export const ledgerTables = Object.keys(primaryKeys) as LedgerTable[];

export const sourceMetadata = { ...demo, version, seed };

export const sourceSchema = z.strictObject({
  metadata: z.strictObject({
    company: z.literal(demo.company), currency: z.literal(demo.currency), synthetic: z.literal(true),
    coverageStart: z.literal(demo.coverageStart), coverageEnd: z.literal(demo.coverageEnd),
    reportingDate: z.literal(demo.reportingDate), version: z.literal(version), seed: z.literal(seed),
  }),
  ledger: ledgerSchema,
});

export type LedgerSource = z.infer<typeof sourceSchema>;
