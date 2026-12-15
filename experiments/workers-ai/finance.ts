const ledger = new Map([
  ["2025-01", { operatingExpenses: 8_100, customers: { "Alder Labs": 6_200, "Beacon Works": 4_100, "Cedar Studio": 2_200 } }],
  ["2025-02", { operatingExpenses: 13_100, customers: { "Alder Labs": 3_500, "Beacon Works": 7_200, "Cedar Studio": 5_600 } }],
]);

const period = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;
const currency = "USD";

function get_financial_summary(year: number, month: number) {
  const monthKey = period(year, month);
  const entry = ledger.get(monthKey);
  if (!entry) return { available: false as const, period: monthKey };

  const revenue = Object.values(entry.customers).reduce((total, amount) => total + amount, 0);
  return {
    available: true as const, period: monthKey, currency, revenue,
    operating_expenses: entry.operatingExpenses,
    operating_profit: revenue - entry.operatingExpenses,
  };
}

function get_customer_revenue(year: number, month: number, limit: number) {
  const monthKey = period(year, month);
  const entry = ledger.get(monthKey);
  if (!entry) return { available: false as const, period: monthKey };

  const customers = Object.entries(entry.customers)
    .sort(([nameA, revenueA], [nameB, revenueB]) => revenueB - revenueA || nameA.localeCompare(nameB))
    .slice(0, limit)
    .map(([customer, revenue]) => ({ customer, revenue }));
  return { available: true as const, period: monthKey, currency, customers };
}

function compare_financial_periods(year: number, first_month: number, second_month: number) {
  const first = get_financial_summary(year, first_month);
  const second = get_financial_summary(year, second_month);
  if (!first.available || !second.available) {
    return { available: false as const, missing_periods: [first, second].filter((month) => !month.available).map((month) => month.period) };
  }

  return {
    available: true as const, currency, first, second,
    change_second_minus_first: {
      revenue: second.revenue - first.revenue,
      operating_profit: second.operating_profit - first.operating_profit,
    },
  };
}

const integer = (minimum: number, maximum: number) => ({ type: "integer", minimum, maximum } as const);
const year = integer(1900, 2100);
const month = integer(1, 12);
const functions = {
  get_financial_summary: {
    description: "Get total revenue, operating expenses and operating profit for a calendar month.",
    fields: { year, month },
    run: (args: Arguments) => get_financial_summary(args.year, args.month),
  },
  get_customer_revenue: {
    description: "Get up to limit customers ranked by revenue, highest first, for a calendar month.",
    fields: { year, month, limit: integer(1, 10) },
    run: (args: Arguments) => get_customer_revenue(args.year, args.month, args.limit),
  },
  compare_financial_periods: {
    description: "Compare two distinct calendar months in one year. Changes are second month minus first month.",
    fields: { year, first_month: month, second_month: month },
    run: (args: Arguments) => compare_financial_periods(args.year, args.first_month, args.second_month),
  },
};

export type Arguments = Record<string, number>;
export type ToolName = keyof typeof functions;
export type ToolResult = ReturnType<(typeof functions)[ToolName]["run"]>;

export const tools = Object.entries(functions).map(([name, { description, fields }]) => ({
  type: "function",
  function: {
    name, description,
    parameters: { type: "object", properties: fields, required: Object.keys(fields), additionalProperties: false },
  },
}));

export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(functions, name);
}

export function prepareTool(name: ToolName, input: string): { args: Arguments; run: () => ToolResult } {
  if (input.length > 512) throw new Error("Tool arguments exceed 512 characters.");

  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    throw new Error("Tool arguments must be valid JSON.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Tool arguments must be a JSON object.");
  }

  const { fields, run } = functions[name];
  const entries = Object.entries(fields);
  if (Object.keys(value).length !== entries.length) throw new Error("Missing or unexpected tool arguments.");

  const args: Arguments = {};
  for (const [key, { minimum, maximum }] of entries) {
    const field: unknown = (value as Record<string, unknown>)[key];
    if (!Object.hasOwn(value, key) || typeof field !== "number" || !Number.isInteger(field) || field < minimum || field > maximum) {
      throw new Error(`${key} must be an integer between ${minimum} and ${maximum}.`);
    }
    args[key] = field;
  }
  if (name === "compare_financial_periods" && args.first_month === args.second_month) {
    throw new Error("Comparison requires two distinct months.");
  }
  return { args, run: () => run(args) };
}
