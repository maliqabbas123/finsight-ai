import type {
  BreakdownLine, BudgetMeasure, BudgetReason, Change, Dimension, FinancialComparison, Financials, ProfitBridge, Ratio,
} from "../../shared/analytics";

export function safeInteger(value: number): number {
  if (!Number.isSafeInteger(value)) throw new Error("Financial value exceeds the safe integer range.");
  return value;
}

export const sum = (values: number[]) => values.reduce((total, value) => safeInteger(total + safeInteger(value)), 0);

function roundedRatio(numerator: bigint, denominator: bigint): Ratio {
  if (denominator <= 0n) return { valueBp: null, reason: "non_positive_denominator" };
  const magnitude = numerator < 0n ? -numerator : numerator;
  const rounded = (magnitude * 20_000n + denominator) / (denominator * 2n);
  return { valueBp: safeInteger(Number(numerator < 0n ? -rounded : rounded)), reason: null };
}

/** Basis points, rounding halves away from zero with exact integer arithmetic. */
export const ratio = (numerator: number, denominator: number) =>
  roundedRatio(BigInt(safeInteger(numerator)), BigInt(safeInteger(denominator)));

export function financials(revenuePence: number, expensesPence: number): Financials {
  const profitPence = safeInteger(revenuePence - expensesPence);
  return { revenuePence, expensesPence, profitPence, margin: ratio(profitPence, revenuePence) };
}

function change(target: number, baseline: number): Change {
  const deltaPence = safeInteger(target - baseline);
  return { deltaPence, relative: ratio(deltaPence, baseline) };
}

function marginChange(target: Financials, baseline: Financials): Ratio {
  if (target.revenuePence <= 0 || baseline.revenuePence <= 0) return ratio(0, 0);
  const [r1, r0] = [BigInt(target.revenuePence), BigInt(baseline.revenuePence)];
  return roundedRatio(BigInt(target.profitPence) * r0 - BigInt(baseline.profitPence) * r1, r1 * r0);
}

export function financialComparison(target: Financials, baseline: Financials | null, unequal: boolean): FinancialComparison {
  return {
    target, baseline, baselineUnavailable: baseline ? null : "outside_coverage",
    warning: baseline && unequal ? "unequal_period_lengths" : null,
    changes: baseline ? {
      revenue: change(target.revenuePence, baseline.revenuePence),
      expenses: change(target.expensesPence, baseline.expensesPence),
      profit: change(target.profitPence, baseline.profitPence),
      marginChangeBp: marginChange(target, baseline),
    } : null,
  };
}

export function budgetMeasure(actualPence: number, budget: number | BudgetReason, kind: "revenue" | "expense" | "profit"): BudgetMeasure {
  if (typeof budget !== "number") return { actualPence, budgetPence: null, reason: budget, variance: null };
  const favorablePence = safeInteger(kind === "expense" ? budget - actualPence : actualPence - budget);
  return {
    actualPence, budgetPence: budget, reason: null,
    variance: {
      favorablePence, direction: favorablePence > 0 ? "favorable" : favorablePence < 0 ? "unfavorable" : "on_budget",
      relative: ratio(favorablePence, budget),
    },
  };
}

export const byId = (a: Dimension, b: Dimension) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export function contributions(kind: "revenue" | "expense", target: BreakdownLine[], baseline: BreakdownLine[]) {
  const amounts = new Map(baseline.map((line) => [line.id, line.amountPence]));
  // Both reports include every dimension, even when its activity is zero.
  return target.map(({ id, label, amountPence }) => {
    const baselinePence = amounts.get(id) ?? 0;
    return {
      id, label, kind, baselinePence, targetPence: amountPence,
      contributionPence: safeInteger(kind === "revenue" ? amountPence - baselinePence : baselinePence - amountPence),
    };
  });
}

export function reconcileBridge(bridge: ProfitBridge): ProfitBridge {
  if (sum(bridge.contributions.map((line) => line.contributionPence)) !== bridge.profitChangePence) {
    throw new Error("Profit driver contributions do not reconcile to the operating profit movement.");
  }
  return bridge;
}
