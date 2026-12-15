import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildManifest, validateSource } from "./ledger-integrity.ts";
import { expenseCategories, months, seed, serviceLines, sourceMetadata } from "./ledger-schema.ts";
import type { Ledger, LedgerSource } from "./ledger-schema.ts";

const customers = [
  "Merewick Bioanalytics", "Hollowmere Habitat Design", "Brindle Quay Mobility", "Larchspire Hospitality",
  "Pendwell Materials", "Ternbrook Energy Systems", "Juniperfen Learning", "Bramblemere Textiles",
  "Westmere Craft Foods", "Ashenford Instruments", "Marshlark Civic Design", "Rowanweir Research",
  "Kestrelbourne Surveying", "Woldhaven Publishing", "Heathercombe Logistics", "Cairnford Ceramics",
  "Ospreywell Acoustics", "Silvermire Packaging", "Copperfen Waterworks", "Asterwick Precision",
];

const fiscalYearEnd = sourceMetadata.reportingDate;
const daysPerMonth = [13, 16, 21, 17, 18, 20, 15, 10, 23, 24, 20, 12];
const pence = (pounds: number) => Math.round(pounds * 100);
const ordinal = (index: number) => String(index + 1).padStart(2, "0");

function addDays(date: string, offset: number): string {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + offset);
  return utc.toISOString().slice(0, 10);
}

function createRandom() {
  let state = seed;
  return (minimum: number, maximum: number) => {
    state = (Math.imul(1_664_525, state) + 1_013_904_223) >>> 0;
    return minimum + Math.floor((state / 2 ** 32) * (maximum - minimum + 1));
  };
}

function recordReceipts(ledger: Ledger) {
  function receipt(receivedOn: string, parts: Array<{ invoice: Ledger["sales_invoices"][number]; amount: number }>) {
    if (receivedOn > fiscalYearEnd) return;
    const id = `pay-${String(ledger.payments.length + 1).padStart(4, "0")}`;
    ledger.payments.push({
      id, reference: `BACS-${id.slice(4)}`, customer_id: parts[0].invoice.customer_id, received_on: receivedOn,
      amount_pence: parts.reduce((total, part) => total + part.amount, 0),
    });
    for (const { invoice, amount } of parts) {
      ledger.payment_allocations.push({ payment_id: id, invoice_id: invoice.id, amount_pence: amount });
    }
  }

  const batchedInvoices = ["inv-202505-02", "inv-202506-02"];
  for (const [index, invoice] of ledger.sales_invoices.entries()) {
    if (batchedInvoices.includes(invoice.id)) continue;
    // Merewick's August–November 2026 retainer stays partly paid across the aging bands.
    const staged = invoice.customer_id === "cust-01" && /^2026-(08|09|10|11)/.test(invoice.issued_on);
    if (staged || index % 9 === 0) {
      const deposit = Math.floor(invoice.face_pence / 3);
      receipt(addDays(invoice.issued_on, 12), [{ invoice, amount: deposit }]);
      if (!staged) receipt(addDays(invoice.due_on, 9 + index % 13), [{ invoice, amount: invoice.face_pence - deposit }]);
    } else {
      receipt(addDays(invoice.issued_on, 21 + index % 21), [{ invoice, amount: invoice.face_pence }]);
    }
  }
  const parts = batchedInvoices.map((id) => {
    const invoice = ledger.sales_invoices.find((row) => row.id === id);
    if (!invoice) throw new Error(`Missing consolidated receipt invoice ${id}.`);
    return { invoice, amount: invoice.face_pence };
  });
  receipt("2025-06-27", parts);
}

export function generateSource(): LedgerSource {
  const random = createRandom();
  const ledger: Ledger = {
    customers: customers.map((name, index) => ({ id: `cust-${ordinal(index)}`, reference: `AC-${ordinal(index)}`, name })),
    service_lines: serviceLines.map(([code, label]) => ({ id: code, code, label })),
    expense_categories: expenseCategories.map(([code, label]) => ({ id: code, code, label })),
    sales_invoices: [], invoice_line_items: [], payments: [], payment_allocations: [], expenses: [],
    monthly_revenue_budgets: [], monthly_expense_budgets: [],
  };

  const contracts = ledger.customers.map((customer, index) => ({
    customer,
    monthlyFee: index === 0 ? 17_400 : index < 13 ? random(16, 35) * 100 : 0,
    dayRate: random(63, 94) * 10,
  }));

  for (const [index, monthStart] of months.entries()) {
    const month = monthStart.slice(0, 7);
    const monthCode = month.replace("-", "");
    const monthIndex = index % 12;
    const laterYear = index >= 12;
    const reducedMerewickScope = index >= 18;
    const autumnDelivery = laterYear && monthIndex >= 6 && monthIndex <= 10;
    const demand = daysPerMonth[monthIndex];
    const expectedRetainers = contracts.reduce((total, contract) => total + contract.monthlyFee, 0);
    const priceFactor = laterYear ? 1.04 : 1;

    for (const [customerIndex, contract] of contracts.entries()) {
      const invoiceId = `inv-${monthCode}-${ordinal(customerIndex)}`;
      const lines: Ledger["invoice_line_items"] = [];
      function line(service: string, label: string, pounds: number) {
        lines.push({ invoice_id: invoiceId, line_no: lines.length + 1, service_line_id: service, label, net_pence: pence(pounds) });
      }
      if (contract.monthlyFee) {
        const fee = customerIndex === 0 && reducedMerewickScope ? 11_200 : contract.monthlyFee;
        line("retainers", "Monthly advisory retainer", fee * priceFactor);
      }
      if (customerIndex === 0 || (customerIndex + index) % 3 === 0) {
        const consultingDays = customerIndex === 0
          ? Math.max(2, demand - (reducedMerewickScope ? 13 : 4))
          : Math.max(1, Math.round(demand / 5) + random(-1, 1));
        line("consulting", "Advisory delivery days", consultingDays * contract.dayRate * priceFactor);
      }
      if ((customerIndex + 2 * index) % 11 === 0 && monthIndex !== 7 && !(autumnDelivery && customerIndex < 6)) {
        line("implementation", "Implementation milestone", (Math.round(demand / 3) + random(1, 4)) * contract.dayRate * priceFactor);
      }
      if (customerIndex > 0 && (customerIndex + index) % 4 === 0) {
        line("support", "Support hours", random(4, 17) * 115);
      }
      if (!lines.length) continue;
      const leadDay = month === "2026-09" || month === "2026-10" ? "05" : "01";
      const issuedOn = `${month}-${customerIndex === 0 ? leadDay : String(3 + customerIndex).padStart(2, "0")}`;
      ledger.sales_invoices.push({
        id: invoiceId, invoice_number: `AF-${monthCode}-${ordinal(customerIndex)}`, customer_id: contract.customer.id,
        issued_on: issuedOn, due_on: addDays(issuedOn, 30),
        face_pence: lines.reduce((total, row) => total + row.net_pence, 0),
      });
      ledger.invoice_line_items.push(...lines);
    }

    const plannedExpenses = {
      payroll: laterYear ? 33_200 : 30_600,
      contractors: laterYear ? 5_800 : 5_300,
      software: laterYear ? 2_100 : 1_550,
      marketing: monthIndex === 7 ? 0 : 1_400,
      rent: laterYear ? 3_590 : 3_460,
      administration: 1_400,
    };

    function expense(category: string, day: number, pounds: number, label: string) {
      const sequence = String(ledger.expenses.length + 1).padStart(4, "0");
      ledger.expenses.push({
        id: `exp-${sequence}`, reference: `EXP-${sequence}`, category_id: category,
        recognized_on: `${month}-${String(day).padStart(2, "0")}`, amount_pence: pence(pounds), label,
      });
    }
    expense("payroll", 26, plannedExpenses.payroll + (laterYear ? 2_300 : 0), "Monthly payroll and employer costs");
    expense("contractors", 24, demand * 255 + random(12, 30) * 25, "Delivery contractor days");
    expense("software", 9, laterYear ? 2_420 : 1_490, "Software licences and subscriptions");
    expense("marketing", 14, monthIndex === 7 ? 290 : 840 + random(4, 18) * 55, "Campaign and design services");
    expense("rent", 1, plannedExpenses.rent, "Office rent");
    expense("administration", 21, 780 + random(8, 25) * 32, "Insurance and business administration");
    if (autumnDelivery) {
      expense("contractors", 27, random(13, 21) * 420, "Northstar delivery recovery contractor days");
      expense("software", 16, 1_180, "Delivery environments and test seats");
    }
    if (month === "2026-10") expense("marketing", 22, 7_800, "Autumn client showcase");
    if (monthIndex === 2) expense("administration", 19, laterYear ? 2_800 : 2_450, "Annual professional indemnity renewal");

    for (const [category, planned] of Object.entries(plannedExpenses)) {
      ledger.monthly_expense_budgets.push({ month_start: monthStart, category_id: category, budget_pence: pence(planned) });
    }
    const revenuePlan = {
      retainers: expectedRetainers * priceFactor,
      consulting: Math.round(demand * 1_440 * priceFactor),
      implementation: monthIndex === 7 ? 0 : Math.round(demand * 490 * priceFactor),
      support: 6_100,
    };
    for (const [service, planned] of Object.entries(revenuePlan)) {
      ledger.monthly_revenue_budgets.push({ month_start: monthStart, service_line_id: service, budget_pence: pence(planned) });
    }
  }

  recordReceipts(ledger);
  return validateSource({ metadata: sourceMetadata, ledger });
}

if (import.meta.main) {
  const output = process.argv[2] ?? "data/demo";
  const source = generateSource();
  const manifest = buildManifest(source);
  await mkdir(output, { recursive: true });
  await writeFile(join(output, "ledger.json"), `${JSON.stringify(source, null, 2)}\n`);
  await writeFile(join(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Generated ${manifest.company} (${manifest.digest}) in ${output}.`);
}
