import type { ExpenseItem } from "@/components/ExpenseModal";
import { isIncomeCategory } from "@/lib/income";

export type PaymentSource = "cash" | "bank" | "mfs";
export const MFS_PROVIDERS = ["bKash", "Nagad", "Rocket", "Upay", "Other"] as const;
export type MfsProvider = typeof MFS_PROVIDERS[number];
export const BANK_CATEGORY = "10000000-0000-4000-8000-000000000006";
export const TRANSFER_CATEGORY = "20000000-0000-4000-8000-000000000003";
const PREFIX = "EXTRACK-MONEY:1:";
const TRANSFER_PREFIX = "EXTRACK-TRANSFER:1:";
const isSource = (s: unknown): s is PaymentSource => s === "cash" || s === "bank" || s === "mfs";
const isMfsProvider = (p: unknown): p is MfsProvider => typeof p === "string" && (MFS_PROVIDERS as readonly string[]).includes(p);
export const walletLabel = (source: PaymentSource, balance = false, mfsProvider?: MfsProvider) =>
  source === "bank" ? (balance ? "Bank Balance" : "Bank / Card") : source === "mfs" ? (balance ? "MFS Balance" : mfsProvider ? `MFS (${mfsProvider})` : "MFS") : balance ? "Cash Balance" : "Cash";
export function transferDetails(note = ""): { from: PaymentSource; to: PaymentSource; note: string; fromMfs?: MfsProvider; toMfs?: MfsProvider } | null {
  if (!note.startsWith(TRANSFER_PREFIX)) return null;
  try {
    const data = JSON.parse(note.slice(TRANSFER_PREFIX.length));
    if (isSource(data.from) && isSource(data.to) && data.from !== data.to && typeof data.note === "string") {
      return { from: data.from, to: data.to, note: data.note, ...(isMfsProvider(data.fromMfs) ? { fromMfs: data.fromMfs } : {}), ...(isMfsProvider(data.toMfs) ? { toMfs: data.toMfs } : {}) };
    }
  } catch { /* Ignore malformed transfer metadata. */ }
  return null;
}
export function encodeTransfer(from: PaymentSource, to: PaymentSource, note: string, fromMfs?: MfsProvider, toMfs?: MfsProvider) {
  if (from === to) throw new Error("Choose two different wallets for a transfer.");
  const payload = { from, to, note: note.trim(), ...(from === "mfs" && fromMfs ? { fromMfs } : {}), ...(to === "mfs" && toMfs ? { toMfs } : {}) };
  const encoded = TRANSFER_PREFIX + JSON.stringify(payload);
  if (encoded.length > 500) throw new Error("Please shorten the note so it fits with its transfer details.");
  return encoded;
}
export const transferNoteCapacity = (from: PaymentSource, to: PaymentSource, note: string, fromMfs?: MfsProvider, toMfs?: MfsProvider) =>
  500 - (TRANSFER_PREFIX + JSON.stringify({ from, to, note: note.trim(), ...(from === "mfs" && fromMfs ? { fromMfs } : {}), ...(to === "mfs" && toMfs ? { toMfs } : {}) })).length;
export function moneyDetails(note = ""): { note: string; source: PaymentSource; mfsProvider?: MfsProvider } | null {
  if (!note.startsWith(PREFIX)) return null;
  try {
    const data = JSON.parse(note.slice(PREFIX.length));
    if (typeof data.note === "string" && isSource(data.source)) {
      return { note: data.note, source: data.source, ...(data.source === "mfs" && isMfsProvider(data.mfsProvider) ? { mfsProvider: data.mfsProvider } : {}) };
    }
  } catch { /* Preserve unrecognized legacy notes verbatim. */ }
  return null;
}
export function encodeMoney(note: string, source: PaymentSource, mfsProvider?: MfsProvider) {
  const payload = { note: note.trim(), source, ...(source === "mfs" && mfsProvider ? { mfsProvider } : {}) };
  const encoded = PREFIX + JSON.stringify(payload);
  if (encoded.length > 500) throw new Error("Please shorten the note so it fits with its payment source.");
  return encoded;
}
// JSON escaping and source metadata count toward the shared 500-character limit.
export const moneyNoteCapacity = (note: string, source: PaymentSource, mfsProvider?: MfsProvider) =>
  500 - (PREFIX + JSON.stringify({ note: note.trim(), source, ...(source === "mfs" && mfsProvider ? { mfsProvider } : {}) })).length;
export function paymentSource(entry: Pick<ExpenseItem, "note" | "categoryId">): PaymentSource {
  const money = moneyDetails(entry.note);
  if (money) return money.source;
  if (entry.note?.startsWith("EXTRACK-LOAN:1:")) {
    try { const d = JSON.parse(entry.note.slice("EXTRACK-LOAN:1:".length)); if (isSource(d.source)) return d.source; } catch { /* Legacy fallback below. */ }
  }
  if (entry.note?.startsWith("EXTRACK-SAVING:1:")) {
    try { const d = JSON.parse(entry.note.slice("EXTRACK-SAVING:1:".length)); if (isSource(d.source)) return d.source; } catch { /* Legacy fallback below. */ }
  }
  const id = typeof entry.categoryId === "string" ? entry.categoryId : entry.categoryId._id;
  return id === BANK_CATEGORY ? "bank" : "cash";
}
export function walletBalances(entries: ExpenseItem[], today: string) {
  const cents = { cash: 0, bank: 0, mfs: 0 };
  const mfsCents: Record<string, number> = {};
  const addMfs = (provider: MfsProvider | undefined, delta: number) => {
    const key = provider ?? "Other";
    mfsCents[key] = (mfsCents[key] ?? 0) + delta;
  };
  for (const entry of entries) {
    if (entry.date > today) continue;
    const transfer = transferDetails(entry.note);
    if (transfer) {
      const delta = Math.round(entry.amount * 100);
      cents[transfer.from] -= delta;
      cents[transfer.to] += delta;
      if (transfer.from === "mfs") addMfs(transfer.fromMfs, -delta);
      if (transfer.to === "mfs") addMfs(transfer.toMfs, delta);
      continue;
    }
    let loanMfs: MfsProvider | undefined;
    if (entry.note?.startsWith("EXTRACK-LOAN:1:")) {
      try {
        const d = JSON.parse(entry.note.slice("EXTRACK-LOAN:1:".length));
        if (d.received === false) continue;
        if (isMfsProvider(d.mfsProvider)) loanMfs = d.mfsProvider;
      } catch { /* Legacy fallback. */ }
    }
    if (entry.note?.startsWith("EXTRACK-SAVING:1:")) {
      try {
        const d = JSON.parse(entry.note.slice("EXTRACK-SAVING:1:".length));
        if (d.funded === false) continue;
        if (isMfsProvider(d.mfsProvider)) loanMfs = d.mfsProvider;
      } catch { /* Legacy fallback. */ }
    }
    const source = paymentSource(entry);
    const delta = Math.round(entry.amount * 100) * (isIncomeCategory(entry.categoryId) ? 1 : -1);
    cents[source] += delta;
    if (source === "mfs") addMfs(moneyDetails(entry.note)?.mfsProvider ?? loanMfs, delta);
  }
  const mfsProviders = Object.fromEntries(Object.entries(mfsCents).map(([k, v]) => [k, v / 100])) as Partial<Record<MfsProvider, number>>;
  return { cash: cents.cash / 100, bank: cents.bank / 100, mfs: cents.mfs / 100, available: (cents.cash + cents.bank + cents.mfs) / 100, mfsProviders };
}
