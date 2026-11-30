import type { CategoryType, ExpenseItem } from "@/components/ExpenseModal";
import { isIncomeCategory } from "@/lib/income";
import { savingDetails } from "@/lib/savings-ledger";
import { transferDetails } from "@/lib/wallet";

export interface BudgetConfig {
  monthlyLimit: number | null;
  categoryLimits: Record<string, number>;
}

export type BudgetLevel = "ok" | "warning" | "over";

export interface BudgetProgress {
  spent: number;
  limit: number;
  remaining: number;
  percent: number;
  level: BudgetLevel;
}

const STORAGE_PREFIX = "exptrack-budgets:";
const EMPTY: BudgetConfig = { monthlyLimit: null, categoryLimits: {} };

// shortcut: budgets are stored per-account in localStorage until a dedicated cloud sync store is added.
export function readBudgets(userId?: string | null): BudgetConfig {
  if (!userId || typeof window === "undefined") return EMPTY;
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + userId);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw);
    const monthlyLimit = typeof parsed.monthlyLimit === "number" && Number.isFinite(parsed.monthlyLimit) && parsed.monthlyLimit > 0
      ? Math.round(parsed.monthlyLimit * 100) / 100
      : null;
    const categoryLimits: Record<string, number> = {};
    if (parsed.categoryLimits && typeof parsed.categoryLimits === "object") {
      for (const [k, v] of Object.entries(parsed.categoryLimits)) {
        if (typeof v === "number" && Number.isFinite(v) && v > 0) categoryLimits[k] = Math.round(v * 100) / 100;
      }
    }
    return { monthlyLimit, categoryLimits };
  } catch {
    return EMPTY;
  }
}

export function writeBudgets(userId: string, config: BudgetConfig) {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_PREFIX + userId, JSON.stringify(config));
  window.dispatchEvent(new Event("exptrack:budgets-change"));
}

export function budgetStatus(spent: number, limit: number): BudgetProgress {
  const spentCents = Math.round(spent * 100);
  const limitCents = Math.max(1, Math.round(limit * 100));
  const percent = Math.round((spentCents / limitCents) * 100);
  const remaining = (limitCents - spentCents) / 100;
  const level: BudgetLevel = spentCents >= limitCents ? "over" : percent >= 80 ? "warning" : "ok";
  return { spent: spentCents / 100, limit: limitCents / 100, remaining, percent, level };
}

export function computeBudgetSummary(
  entries: ExpenseItem[],
  categories: CategoryType[],
  config: BudgetConfig,
  today: string,
) {
  let totalCents = 0;
  const byCategoryCents = new Map<string, number>();

  for (const entry of entries) {
    if (entry.date > today || isIncomeCategory(entry.categoryId) || transferDetails(entry.note) || savingDetails(entry)?.funded === false) continue;
    const cents = Math.round(entry.amount * 100);
    totalCents += cents;
    const catId = typeof entry.categoryId === "string" ? entry.categoryId : entry.categoryId._id;
    byCategoryCents.set(catId, (byCategoryCents.get(catId) ?? 0) + cents);
  }

  const overall = config.monthlyLimit && config.monthlyLimit > 0
    ? budgetStatus(totalCents / 100, config.monthlyLimit)
    : null;

  const categoryMap = new Map(categories.map((c) => [c._id, c]));
  const perCategory = Object.entries(config.categoryLimits)
    .filter(([, limit]) => limit > 0)
    .map(([id, limit]) => {
      const cat = categoryMap.get(id);
      const spent = (byCategoryCents.get(id) ?? 0) / 100;
      return {
        id,
        name: cat?.name ?? "Category",
        icon: cat?.icon ?? "🏷️",
        ...budgetStatus(spent, limit),
      };
    })
    .sort((a, b) => b.percent - a.percent || b.spent - a.spent);

  return { overall, perCategory };
}
