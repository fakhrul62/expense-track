import type { ExpenseItem } from "@/components/ExpenseModal";
import type { MfsProvider, PaymentSource } from "@/lib/wallet";

const PREFIX = "EXTRACK-SAVING:1:";
export const SAVING_CATEGORY = "20000000-0000-4000-8000-000000000004";
export type SavingFrequency = "monthly" | "weekly" | "one-time";

export type SavingDetails = {
  kind: "plan" | "deposit";
  title: string;
  note: string;
  savingId?: string;
  funded?: boolean;
  target?: number;
  installment?: number;
  frequency?: SavingFrequency;
  source?: PaymentSource;
  mfsProvider?: MfsProvider;
};

export function savingDetails(item: ExpenseItem): SavingDetails | null {
  if (!item.note?.startsWith(PREFIX)) return null;
  try {
    const data = JSON.parse(item.note.slice(PREFIX.length));
    if (
      typeof data.title === "string" &&
      typeof data.note === "string" &&
      (data.kind === "plan" || (data.kind === "deposit" && typeof data.savingId === "string")) &&
      (data.funded === undefined || typeof data.funded === "boolean")
    ) {
      return data;
    }
  } catch { /* Ignore malformed saving metadata. */ }
  return null;
}

export const encodeSaving = (details: SavingDetails) => {
  const encoded = PREFIX + JSON.stringify(details);
  if (encoded.length > 500) throw new Error("Please shorten the saving title or note.");
  return encoded;
};

function addInterval(dateStr: string, frequency: SavingFrequency): string | null {
  if (frequency === "one-time" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  if (frequency === "weekly") {
    const dt = new Date(Date.UTC(y, m - 1, d + 7));
    return dt.toISOString().slice(0, 10);
  }
  const nextMonthIndex = m; // 0-based next month
  const lastDayOfNextMonth = new Date(Date.UTC(y, nextMonthIndex + 1, 0)).getUTCDate();
  const dt = new Date(Date.UTC(y, nextMonthIndex, Math.min(d, lastDayOfNextMonth)));
  return dt.toISOString().slice(0, 10);
}

export function savingSummaries(entries: ExpenseItem[], today: string) {
  const plans: { entry: ExpenseItem; details: SavingDetails }[] = [];
  const depositsByPlan = new Map<string, ExpenseItem[]>();

  for (const entry of entries) {
    const details = savingDetails(entry);
    if (!details) continue;
    if (details.kind === "plan") plans.push({ entry, details });
    else if (details.kind === "deposit" && details.savingId) {
      const list = depositsByPlan.get(details.savingId) ?? [];
      list.push(entry);
      depositsByPlan.set(details.savingId, list);
    }
  }

  return plans.map(({ entry, details }) => {
    const deposits = (depositsByPlan.get(entry._id) ?? []).sort((a, b) => b.date.localeCompare(a.date));
    const initialCents = entry.date <= today ? Math.round(entry.amount * 100) : 0;
    const depositCents = deposits.filter((d) => d.date <= today).reduce((sum, d) => sum + Math.round(d.amount * 100), 0);
    const savedCents = initialCents + depositCents;
    const targetCents = details.target && details.target > 0 ? Math.round(details.target * 100) : 0;
    const frequency: SavingFrequency = details.frequency ?? "monthly";
    const latestDate = deposits[0]?.date ?? entry.date;
    const nextDueDate = targetCents > 0 && savedCents >= targetCents ? null : addInterval(latestDate, frequency);
    return {
      ...entry,
      details,
      deposits,
      saved: savedCents / 100,
      target: targetCents / 100,
      remaining: targetCents > 0 ? Math.max(0, targetCents - savedCents) / 100 : 0,
      percent: targetCents > 0 ? Math.min(100, Math.round((savedCents / targetCents) * 100)) : 0,
      installment: details.installment ?? 0,
      frequency,
      nextDueDate,
    };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

export type SavingSummary = ReturnType<typeof savingSummaries>[number];
