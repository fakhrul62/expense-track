import { moneyDetails, transferDetails, walletLabel, type MfsProvider, type PaymentSource } from "@/lib/wallet";
import { savingDetails } from "@/lib/savings-ledger";
import { isIncomeCategory } from "@/lib/income";
import type { ExpenseItem } from "@/components/ExpenseModal";

// Keep each cash movement in the existing, atomically saved and synced ledger.
// A versioned envelope associates repayments with their original borrowing.
const PREFIX = "EXTRACK-LOAN:1:";
export const LOAN_CATEGORY = "10000000-0000-4000-8000-000000000002";
export const REPAYMENT_CATEGORY = "20000000-0000-4000-8000-000000000001";
export const LENT_CATEGORY = "20000000-0000-4000-8000-000000000002";
export const COLLECTION_CATEGORY = "10000000-0000-4000-8000-000000000003";
export type LoanDirection = "borrowed" | "lent";
type Details = { kind: "loan" | "payment" | "addition"; lender: string; note: string; loanId?: string; received?: boolean; direction?: LoanDirection; source?: PaymentSource; mfsProvider?: MfsProvider };
export const loanDirection = (details: Details): LoanDirection => details.direction === "lent" ? "lent" : "borrowed";
export function loanDetails(item: ExpenseItem): Details | null {
  const category = typeof item.categoryId === "string" ? item.categoryId : item.categoryId._id;
  if (item.note?.startsWith(PREFIX)) {
    try {
      const data = JSON.parse(item.note.slice(PREFIX.length));
      const lent = data.direction === "lent";
      if (typeof data.lender === "string" && typeof data.note === "string" &&
        (data.direction === undefined || data.direction === "borrowed" || lent) &&
        (data.received === undefined || typeof data.received === "boolean") &&
        ((data.kind === "loan" && (lent ? !isIncomeCategory(category) : category === LOAN_CATEGORY)) ||
        (data.kind === "addition" && (lent ? !isIncomeCategory(category) : category === LOAN_CATEGORY) && typeof data.loanId === "string") ||
        (data.kind === "payment" && (lent ? category === COLLECTION_CATEGORY : !isIncomeCategory(category)) && typeof data.loanId === "string"))) return data;
    } catch { /* Legacy notes remain readable. */ }
  }
  return category === LOAN_CATEGORY ? { kind: "loan", lender: item.note?.trim() || "Loan received", note: "" } : null;
}
export const encodeLoan = (details: Details) => {
  const encoded = PREFIX + JSON.stringify(details);
  if (encoded.length > 500) throw new Error("Please shorten the lender name or note.");
  return encoded;
};
export const isPersonalSpending = (item: ExpenseItem) =>
  !isIncomeCategory(item.categoryId) && !transferDetails(item.note) && !loanDetails(item) && !savingDetails(item);
export function transactionNote(item: ExpenseItem) {
  const transfer = transferDetails(item.note);
  if (transfer) return `${walletLabel(transfer.from, false, transfer.fromMfs)} → ${walletLabel(transfer.to, false, transfer.toMfs)}${transfer.note ? ` · ${transfer.note}` : ""}`;
  const saving = savingDetails(item);
  if (saving) return `${saving.kind === "deposit" ? "Installment · " : "Savings · "}${saving.title}${saving.note ? ` · ${saving.note}` : ""}`;
  const details = loanDetails(item);
  const lent = details && loanDirection(details) === "lent";
  return details ? `${details.kind === "payment" ? lent ? "Paid back by " : "Repaid to " : details.kind === "addition" ? lent ? "Lent more to " : "Borrowed more from " : lent ? "Lent to " : "Borrowed from "}${details.lender}${details.note ? ` · ${details.note}` : ""}` : moneyDetails(item.note)?.note ?? item.note;
}
export function loanSummaries(entries: ExpenseItem[], today: string) {
  const principals: { entry: ExpenseItem; details: Details }[] = [];
  const groups = new Map<string, ExpenseItem[]>();
  const additionGroups = new Map<string, ExpenseItem[]>();
  for (const entry of entries) {
    const details = loanDetails(entry);
    if (details?.kind === "loan") principals.push({ entry, details });
    else if (details?.kind === "payment") {
      const key = `${loanDirection(details)}:${details.loanId}`;
      const payments = groups.get(key) ?? [];
      payments.push(entry); groups.set(key, payments);
    } else if (details?.kind === "addition") {
      const key = `${loanDirection(details)}:${details.loanId}`;
      const additions = additionGroups.get(key) ?? [];
      additions.push(entry); additionGroups.set(key, additions);
    }
  }
  return principals.map(({ entry, details }) => {
    const key = `${loanDirection(details)}:${entry._id}`;
    const payments = (groups.get(key) ?? []).sort((a,b) => b.date.localeCompare(a.date));
    const additions = (additionGroups.get(key) ?? []).sort((a,b) => b.date.localeCompare(a.date));
    const paidCents = payments.filter(p => p.date <= today).reduce((sum,p) => sum + Math.round(p.amount * 100), 0);
    const addedCents = additions.filter(a => a.date <= today).reduce((sum,a) => sum + Math.round(a.amount * 100), 0);
    const scheduledAddedCents = additions.reduce((sum,a) => sum + Math.round(a.amount * 100), 0);
    const postedPrincipalCents = (entry.date <= today ? Math.round(entry.amount * 100) : 0) + addedCents;
    const principalCents = entry.date > today ? Math.round(entry.amount * 100) + scheduledAddedCents : postedPrincipalCents;
    return { ...entry, principalAmount: entry.amount, amount: principalCents / 100, details, payments, additions, paid: paidCents / 100,
      remaining: Math.max(0, principalCents - paidCents) / 100,
      postedRemaining: Math.max(0, postedPrincipalCents - paidCents) / 100,
      credit: Math.max(0, paidCents - principalCents) / 100 };
  }).sort((a,b) => b.date.localeCompare(a.date));
}
export type LoanSummary = ReturnType<typeof loanSummaries>[number];
