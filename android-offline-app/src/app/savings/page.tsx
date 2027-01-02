"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PiggyBank, Plus, X, Check, ChevronDown, Trash2, CalendarClock, Pencil } from "lucide-react";
import DeleteConfirmModal from "@/components/DeleteConfirmModal";
import Navbar from "@/components/Navbar";
import BottomNav from "@/components/BottomNav";
import ExpenseModal, { type CategoryType, type ExpenseItem } from "@/components/ExpenseModal";
import PaymentSourcePicker from "@/components/PaymentSourcePicker";
import { addSaving, updateSaving, depositSaving, updateSavingDeposit, deleteSaving, deleteSavingDeposit, getTransactions, getCategories, localDate, errorMessage } from "@/lib/local-store";
import { savingDetails, savingSummaries, type SavingFrequency, type SavingSummary } from "@/lib/savings-ledger";
import { entryMfsProvider, paymentSource, walletLabel, type MfsProvider, type PaymentSource } from "@/lib/wallet";
import { useAuth } from "@/context/AuthContext";
import { useModal } from "@/lib/use-modal";

const money = (value: number) => `৳ ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default function SavingsPage() {
  const { user } = useAuth();
  const [savings, setSavings] = useState<SavingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState<"add" | { mode: "deposit" | "edit"; plan: SavingSummary } | { mode: "editDeposit"; plan: SavingSummary; entry: ExpenseItem } | null>(null);
  const [deleting, setDeleting] = useState<SavingSummary | null>(null);
  const [deletingDeposit, setDeletingDeposit] = useState<{ plan: SavingSummary; deposit: ExpenseItem } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const deleteInProgress = useRef(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [categories, setCategories] = useState<CategoryType[]>([]);
  const request = useRef(0);

  const refresh = useCallback(async () => {
    const version = ++request.current;
    try {
      const [entries, cats] = await Promise.all([getTransactions(undefined, true), getCategories()]);
      if (version !== request.current) return;
      setSavings(savingSummaries(entries, localDate()));
      setCategories(cats);
      setError("");
    } catch (e) {
      if (version === request.current) setError(errorMessage(e));
    } finally {
      if (version === request.current) setLoading(false);
    }
  }, []);

  const invalidate = useCallback(() => { request.current++; }, []);

  useEffect(() => {
    if (!user) return;
    void Promise.resolve().then(refresh);
    const update = () => { void refresh(); };
    window.addEventListener("exptrack:cloud-change", update);
    window.addEventListener("exptrack:local-change", update);
    window.addEventListener("exptrack:resume", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      invalidate();
      window.removeEventListener("exptrack:cloud-change", update);
      window.removeEventListener("exptrack:local-change", update);
      window.removeEventListener("exptrack:resume", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [user, refresh, invalidate]);

  const removeSaving = async () => {
    if (!deleting || deleteInProgress.current) return;
    deleteInProgress.current = true;
    setDeleteBusy(true);
    try { await deleteSaving(deleting._id); setDeleting(null); await refresh(); }
    catch (e) { setError(errorMessage(e)); }
    finally { deleteInProgress.current = false; setDeleteBusy(false); }
  };

  const removeDeposit = async () => {
    if (!deletingDeposit || deleteInProgress.current) return;
    deleteInProgress.current = true;
    setDeleteBusy(true);
    try { await deleteSavingDeposit(deletingDeposit.deposit._id); setDeletingDeposit(null); await refresh(); }
    catch (e) { setError(errorMessage(e)); }
    finally { deleteInProgress.current = false; setDeleteBusy(false); }
  };

  const today = localDate();
  const totalSaved = savings.reduce((sum, s) => sum + Math.round(s.saved * 100), 0) / 100;
  const upcomingInstallment = savings
    .filter((s) => s.nextDueDate && s.installment > 0)
    .sort((a, b) => (a.nextDueDate ?? "").localeCompare(b.nextDueDate ?? ""))[0];

  const shown = savings;

  return (
    <div className="min-h-screen pb-32 md:pb-12">
      <Navbar onOpenAddExpense={() => setExpenseOpen(true)} />
      <main className="max-w-2xl mx-auto px-4 py-5 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-mono-retro font-black text-xl flex items-center gap-2"><PiggyBank size={24} /> SAVINGS</h1>
            <p className="text-xs opacity-70 mt-1">Track deposits, DPS, and upcoming installments.</p>
          </div>
          <button className="retro-btn px-3 text-xs flex items-center gap-1 shrink-0" onClick={() => setForm("add")}>
            <Plus size={16} /> ADD SAVINGS
          </button>
        </div>

        <section className="retro-box-lg p-5 space-y-4" aria-label="Savings totals">
          <div className="grid grid-cols-2 gap-4">
            <div className="min-w-0">
              <p className="text-xs opacity-80 font-bold">TOTAL SAVED</p>
              <p data-testid="savings-total" className="text-2xl font-bold tabular-nums mt-1 break-all">{money(totalSaved)}</p>
              <p className="text-xs opacity-80 mt-1">{savings.length} {savings.length === 1 ? "plan" : "plans"}</p>
            </div>
            <div className="min-w-0 border-l border-current/20 pl-4">
              <p className="text-xs opacity-80 font-bold">NEXT INSTALLMENT</p>
              {upcomingInstallment ? (
                <>
                  <p className="text-xl sm:text-2xl font-bold tabular-nums mt-1 break-all">{money(upcomingInstallment.installment)}</p>
                  <p className="text-xs opacity-80 mt-1 truncate">{upcomingInstallment.details.title} · {dateLabel(upcomingInstallment.nextDueDate!)}</p>
                </>
              ) : (
                <>
                  <p className="text-xl font-bold mt-1">—</p>
                  <p className="text-xs opacity-80 mt-1">No scheduled due</p>
                </>
              )}
            </div>
          </div>
        </section>

        {error && <p role="alert" className="retro-box p-3 text-sm">{error}<button onClick={refresh} className="retro-btn-secondary px-3 ml-2">Retry</button></p>}

        {loading ? (
          <p className="retro-box p-6 font-mono-retro text-sm">Loading savings…</p>
        ) : !shown.length ? (
          <div className="retro-box p-8 text-center space-y-3">
            <PiggyBank className="mx-auto opacity-50" size={36} />
            <h2 className="font-mono-retro font-bold">No savings logged yet</h2>
            <p className="text-sm opacity-70">Log a deposit, DPS, or savings goal to track your progress and installments.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {shown.map((plan) => (
              <article key={plan._id} className="retro-box p-4 space-y-3">
                <div className="flex justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-mono-retro font-bold break-words">{plan.details.title}</h2>
                    <p className="text-xs opacity-60 mt-1">Started {dateLabel(plan.date)}</p>
                  </div>
                  <span className="self-start text-[10px] font-mono-retro font-bold px-2 py-1 rounded-sm bg-teal-700/15 text-teal-800 dark:text-teal-300 uppercase">
                    {plan.frequency}
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setForm({ mode: "edit", plan })}
                    aria-label={`Edit savings ${plan.details.title}`}
                    className="retro-btn-secondary px-2 text-[10px] font-mono-retro gap-1"
                  >
                    <Pencil size={13} /> EDIT
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(plan)}
                    aria-label={`Delete savings ${plan.details.title}`}
                    className="retro-btn-danger px-2 text-[10px] font-mono-retro gap-1"
                  >
                    <Trash2 size={13} /> DELETE PLAN
                  </button>
                </div>

                {plan.details.note && <p className="text-sm opacity-75 break-words">{plan.details.note}</p>}
                {plan.details.funded === false && <p className="text-xs opacity-60">Existing savings · wallet balance unchanged</p>}

                <div className="font-mono-retro">
                  <p className="text-[10px] opacity-60">TOTAL SAVED</p>
                  <p className="font-bold text-xl break-all tabular-nums">{money(plan.saved)}</p>
                  {plan.target > 0 && (
                    <p className="text-[11px] opacity-70 mt-1">
                      Goal: {money(plan.target)} ({plan.percent}%) · {plan.remaining > 0 ? `${money(plan.remaining)} to go` : "Goal reached!"}
                    </p>
                  )}
                </div>

                {plan.target > 0 && (
                  <div className="h-1.5 bg-current/10 overflow-hidden rounded-full" role="progressbar" aria-label={`Savings progress for ${plan.details.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={plan.percent}>
                    <div className="h-full bg-teal-600 dark:bg-teal-400 rounded-full" style={{ width: `${plan.percent}%` }} />
                  </div>
                )}

                {plan.nextDueDate && (
                  <p className={`text-xs font-mono-retro flex items-center gap-1.5 ${plan.nextDueDate <= today ? "text-orange-700 dark:text-orange-300 font-bold" : "opacity-80"}`}>
                    <CalendarClock size={14} />
                    <span>
                      Next installment: {dateLabel(plan.nextDueDate)}
                      {plan.installment > 0 ? ` · ${money(plan.installment)}` : ""}
                      {plan.nextDueDate <= today ? " (Due)" : ""}
                    </span>
                  </p>
                )}

                <button className="retro-btn-secondary w-full text-xs font-mono-retro" onClick={() => setForm({ mode: "deposit", plan })}>
                  LOG INSTALLMENT / DEPOSIT
                </button>

                {plan.deposits.length > 0 && (
                  <details className="border-t border-current/15 pt-2">
                    <summary className="text-xs font-mono-retro cursor-pointer py-1 flex items-center justify-between">
                      DEPOSIT HISTORY ({plan.deposits.length}) <ChevronDown size={14} />
                    </summary>
                    <ul className="mt-2 space-y-2">
                      {plan.deposits.map((d) => {
                        const dDetails = savingDetails(d);
                        return (
                          <li key={d._id} className="flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <span>{dateLabel(d.date)}</span>
                              <span className="opacity-60 ml-2">{walletLabel(paymentSource(d), false, entryMfsProvider(d))}</span>
                              {dDetails?.note && <span className="block text-[11px] opacity-70 truncate">{dDetails.note}</span>}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="font-mono-retro font-bold">{money(d.amount)}</span>
                              <button
                                type="button"
                                onClick={() => setForm({ mode: "editDeposit", plan, entry: d })}
                                aria-label={`Edit deposit of ${money(d.amount)} on ${dateLabel(d.date)}`}
                                className="retro-btn-secondary p-1 min-h-[26px] min-w-[26px] flex items-center justify-center"
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingDeposit({ plan, deposit: d })}
                                aria-label={`Delete deposit of ${money(d.amount)} on ${dateLabel(d.date)}`}
                                className="retro-btn-danger p-1 min-h-[26px] min-w-[26px] flex items-center justify-center"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
              </article>
            ))}
          </div>
        )}
      </main>

      <BottomNav onOpenAddExpense={() => setExpenseOpen(true)} />
      <ExpenseModal isOpen={expenseOpen} onClose={() => setExpenseOpen(false)} onSuccess={refresh} categories={categories} />
      <DeleteConfirmModal
        isOpen={!!deleting}
        title="DELETE SAVINGS PLAN"
        message={`Delete "${deleting?.details.title ?? ""}" and all ${deleting?.deposits.length ?? 0} linked deposits? Your wallet balances will be recalculated.`}
        loading={deleteBusy}
        onClose={() => setDeleting(null)}
        onConfirm={removeSaving}
      />
      <DeleteConfirmModal
        isOpen={!!deletingDeposit}
        title="DELETE DEPOSIT"
        message={`Delete the ${deletingDeposit ? money(deletingDeposit.deposit.amount) : ""} deposit on ${deletingDeposit ? dateLabel(deletingDeposit.deposit.date) : ""}? Your wallet balance will be recalculated.`}
        loading={deleteBusy}
        onClose={() => setDeletingDeposit(null)}
        onConfirm={removeDeposit}
      />
      {form && (
        <SavingForm
          key={form === "add" ? "add" : `${form.mode}-${form.plan._id}-${"entry" in form ? form.entry._id : ""}`}
          mode={form === "add" ? "add" : form.mode}
          plan={form === "add" ? undefined : form.plan}
          entry={form !== "add" && "entry" in form ? form.entry : undefined}
          onClose={() => setForm(null)}
          onSuccess={refresh}
        />
      )}
    </div>
  );
}

function SavingForm({ mode, plan, entry, onClose, onSuccess }: { mode: "add" | "deposit" | "edit" | "editDeposit"; plan?: SavingSummary; entry?: ExpenseItem; onClose: () => void; onSuccess: () => Promise<void> }) {
  const isDeposit = mode === "deposit" && !!plan;
  const isEditDeposit = mode === "editDeposit" && !!plan && !!entry;
  const isDepositMode = isDeposit || isEditDeposit;
  const isEdit = mode === "edit" && !!plan;
  const entryDetails = entry ? savingDetails(entry) : null;
  const [title, setTitle] = useState(() => isEdit ? plan.details.title : "");
  const [amount, setAmount] = useState(() => isEdit ? String(plan.amount) : isEditDeposit ? String(entry.amount) : isDeposit && plan?.installment ? plan.installment.toString() : "");
  const [target, setTarget] = useState(() => isEdit && plan.target > 0 ? String(plan.target) : "");
  const [installment, setInstallment] = useState(() => isEdit && plan.installment > 0 ? String(plan.installment) : "");
  const [frequency, setFrequency] = useState<SavingFrequency>(() => isEdit ? plan.frequency : "monthly");
  const [funded, setFunded] = useState(() => isEdit ? plan.details.funded !== false : true);
  const [source, setSource] = useState<PaymentSource>(() => isEditDeposit ? paymentSource(entry) : plan ? paymentSource(plan) : "bank");
  const [mfsProvider, setMfsProvider] = useState<MfsProvider>(() => isEditDeposit ? (entryDetails?.mfsProvider ?? "bKash") : (plan?.details.mfsProvider ?? "bKash"));
  const [note, setNote] = useState(() => isEdit ? plan.details.note : isEditDeposit ? (entryDetails?.note ?? "") : "");
  const [date, setDate] = useState(() => isEdit ? plan.date : isEditDeposit ? entry.date : localDate());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  useModal(true, onClose, busy);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      if (isDeposit) {
        await depositSaving(plan._id, Number(amount), date, note, source, source === "mfs" ? mfsProvider : undefined);
      } else if (isEditDeposit) {
        await updateSavingDeposit(entry._id, { amount: Number(amount), date, note, source, ...(source === "mfs" ? { mfsProvider } : {}) });
      } else if (isEdit) {
        await updateSaving(plan._id, {
          title,
          amount: Number(amount),
          target: target ? Number(target) : undefined,
          installment: installment ? Number(installment) : undefined,
          frequency,
          date,
          note,
          funded,
          source,
          ...(source === "mfs" ? { mfsProvider } : {}),
        });
      } else {
        await addSaving({
          title,
          amount: Number(amount),
          target: target ? Number(target) : undefined,
          installment: installment ? Number(installment) : undefined,
          frequency,
          date,
          note,
          funded,
          source,
          ...(source === "mfs" ? { mfsProvider } : {}),
        });
      }
      await onSuccess();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const today = localDate();
  const earliestDeposit = isEdit ? plan.deposits.map(d => d.date).sort()[0] : undefined;
  const maxDate = isEdit ? (earliestDeposit && (funded ? earliestDeposit < today : true) ? earliestDeposit : (funded ? today : undefined)) : (isDepositMode || funded ? today : undefined);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4 py-6">
      <section role="dialog" aria-modal="true" aria-labelledby="saving-form-title" className="retro-box-lg p-5 w-full max-w-md max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 id="saving-form-title" className="font-mono-retro font-bold">{isDeposit ? "LOG DEPOSIT / INSTALLMENT" : isEditDeposit ? "EDIT DEPOSIT" : isEdit ? "EDIT SAVINGS" : "ADD SAVINGS"}</h2>
          <button type="button" aria-label="Close savings form" disabled={busy} onClick={onClose} className="retro-btn-secondary p-2">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {isDepositMode ? (
            <p className="text-sm font-mono-retro font-bold break-words">{plan.details.title} · {money(plan.saved)} saved</p>
          ) : (
            <label className="block text-xs font-mono-retro">
              Savings name / place
              <input autoFocus required maxLength={80} disabled={busy} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. BRAC DPS, bKash Savings, Sanchaypatra" className="retro-input w-full mt-2" />
            </label>
          )}

          {!isDepositMode && (
            <label className="flex gap-2 items-start text-xs">
              <input type="checkbox" checked={!funded} onChange={(e) => setFunded(!e.target.checked)} disabled={busy} className="mt-0.5" />
              <span>
                Already saved earlier
                <span className="block opacity-80 mt-1">Record existing savings without deducting from your current wallets.</span>
              </span>
            </label>
          )}

          {(isDepositMode || funded) && (
            <PaymentSourcePicker
              value={source}
              onChange={setSource}
              mfsProvider={mfsProvider}
              onMfsChange={setMfsProvider}
              label="PAY FROM"
              balanceLabels
              disabled={busy}
            />
          )}

          <label className="block text-xs font-mono-retro">
            {isDepositMode ? "Deposit amount (৳)" : "Initial deposit / saved amount (৳)"}
            <input autoFocus={isDepositMode} type="number" required min="0.01" max="999999999.99" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={busy} className="retro-input w-full mt-2" />
          </label>

          {!isDepositMode && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-mono-retro">
                Goal target (optional)
                <input type="number" min="0" max="999999999.99" step="0.01" placeholder="e.g. 100000" value={target} onChange={(e) => setTarget(e.target.value)} disabled={busy} className="retro-input w-full mt-2" />
              </label>
              <label className="block text-xs font-mono-retro">
                Installment (optional)
                <input type="number" min="0" max="999999999.99" step="0.01" placeholder="e.g. 2000" value={installment} onChange={(e) => setInstallment(e.target.value)} disabled={busy} className="retro-input w-full mt-2" />
              </label>
            </div>
          )}

          {!isDepositMode && (
            <div role="group" aria-label="Installment frequency" className="grid grid-cols-3 gap-2">
              {([["monthly", "Monthly"], ["weekly", "Weekly"], ["one-time", "One-time"]] as const).map(([val, label]) => (
                <button key={val} type="button" disabled={busy} aria-pressed={frequency === val} onClick={() => setFrequency(val)} className={`${frequency === val ? "retro-btn" : "retro-btn-secondary"} py-2 text-xs font-mono-retro`}>
                  {label}
                </button>
              ))}
            </div>
          )}

          <label className="block text-xs font-mono-retro">
            {isDepositMode ? "Deposit date" : "Start date"}
            <input type="date" required min={isDepositMode ? plan?.date : undefined} max={maxDate} value={date} disabled={busy} onChange={(e) => setDate(e.target.value)} className="retro-input w-full mt-2" />
          </label>

          <label className="block text-xs font-mono-retro">
            Note (optional)
            <textarea maxLength={150} rows={2} value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} className="retro-input w-full mt-2" />
          </label>

          <p className="text-xs opacity-80">
            {isDepositMode || funded
              ? `This amount will be deducted from your ${walletLabel(source, false, source === "mfs" ? mfsProvider : undefined)} balance.`
              : "Only your savings record will be updated. Wallet balances stay unchanged."}
          </p>

          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}

          <button type="submit" disabled={busy} className="retro-btn w-full text-xs flex items-center justify-center gap-2">
            <Check size={16} />
            {busy ? "SAVING…" : isDeposit ? "SAVE DEPOSIT" : (isEdit || isEditDeposit) ? "SAVE CHANGES" : "SAVE SAVINGS"}
          </button>
        </form>
      </section>
    </div>
  );
}
