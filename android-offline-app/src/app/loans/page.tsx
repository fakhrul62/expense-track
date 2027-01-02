"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HandCoins, Plus, X, Check, ChevronDown, Trash2, Pencil } from "lucide-react";
import DeleteConfirmModal from "@/components/DeleteConfirmModal";
import Navbar from "@/components/Navbar";
import BottomNav from "@/components/BottomNav";
import ExpenseModal, { type CategoryType, type ExpenseItem } from "@/components/ExpenseModal";
import { addLoan, updateLoan, addToLoan, updateLoanAddition, repayLoan, updateLoanPayment, deleteLoan, deleteLoanPayment, deleteLoanAddition, getTransactions, getCategories, localDate, errorMessage } from "@/lib/local-store";
import { loanDetails, loanSummaries, loanDirection, type LoanDirection, type LoanSummary } from "@/lib/loan-ledger";
import { useAuth } from "@/context/AuthContext";
import PaymentSourcePicker from "@/components/PaymentSourcePicker";
import { entryMfsProvider, paymentSource, walletLabel, type MfsProvider, type PaymentSource } from "@/lib/wallet";
import { useModal } from "@/lib/use-modal";

const money = (value: number) => `৳ ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default function LoansPage() {
  const { user } = useAuth();
  const [loans, setLoans] = useState<LoanSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("active");
  const [directionFilter, setDirectionFilter] = useState<"all" | LoanDirection>("all");
  const [form, setForm] = useState<"add" | { mode: "edit" | "repay" | "addMore"; loan: LoanSummary } | { mode: "editAddition" | "editPayment"; loan: LoanSummary; entry: ExpenseItem } | null>(null);
  const [deleting, setDeleting] = useState<LoanSummary | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<{ kind: "payment" | "addition"; loan: LoanSummary; entry: ExpenseItem } | null>(null);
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
      setLoans(loanSummaries(entries, localDate())); setCategories(cats); setError("");
    } catch (e) { if (version === request.current) setError(errorMessage(e)); }
    finally { if (version === request.current) setLoading(false); }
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
    return () => { invalidate(); window.removeEventListener("exptrack:cloud-change", update); window.removeEventListener("exptrack:local-change", update); window.removeEventListener("exptrack:resume", update); document.removeEventListener("visibilitychange", update); };
  }, [user, refresh, invalidate]);
  const removeLoan = async () => {
    if (!deleting || deleteInProgress.current) return;
    deleteInProgress.current = true; setDeleteBusy(true);
    try { await deleteLoan(deleting._id); setDeleting(null); await refresh(); }
    catch (e) { setError(errorMessage(e)); }
    finally { deleteInProgress.current = false; setDeleteBusy(false); }
  };
  const removeEntry = async () => {
    if (!deletingEntry || deleteInProgress.current) return;
    deleteInProgress.current = true; setDeleteBusy(true);
    try {
      if (deletingEntry.kind === "addition") await deleteLoanAddition(deletingEntry.entry._id);
      else await deleteLoanPayment(deletingEntry.entry._id);
      setDeletingEntry(null); await refresh();
    }
    catch (e) { setError(errorMessage(e)); }
    finally { deleteInProgress.current = false; setDeleteBusy(false); }
  };
  const matchesStatus = (loan: LoanSummary, view: string) => view === "all" || (view === "cleared" ? loan.remaining === 0 : loan.remaining > 0);
  const baseFiltered = loans.filter(l => directionFilter === "all" || loanDirection(l.details) === directionFilter);
  const hasFilters = directionFilter !== "all";
  const shown = baseFiltered.filter(l => matchesStatus(l, filter));
  const outstanding = (direction: LoanDirection) => loans.filter(l => loanDirection(l.details) === direction).reduce((n,l) => n + Math.round(l.postedRemaining * 100),0) / 100;
  return <div className="min-h-screen pb-32 md:pb-12">
    <Navbar onOpenAddExpense={() => setExpenseOpen(true)} />
    <main className="max-w-2xl mx-auto px-4 py-5 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div><h1 className="font-mono-retro font-black text-xl flex items-center gap-2"><HandCoins size={24} /> LOANS</h1><p className="text-xs opacity-70 mt-1">Track your loans and repayments.</p></div>
        <button className="retro-btn px-3 text-xs flex items-center gap-1 shrink-0" onClick={() => setForm("add")}><Plus size={16} /> ADD LOAN</button>
      </div>
      <section className="retro-box-lg p-5 space-y-4" aria-label="Loan totals">
        <div className="grid grid-cols-2 gap-4"><div className="min-w-0"><p className="text-xs opacity-80 font-bold">I OWE</p><p data-testid="loan-total" className="text-2xl font-bold tabular-nums mt-1 break-all">{money(outstanding("borrowed"))}</p><p className="text-xs opacity-80 mt-1">Left to repay</p></div><div className="min-w-0 border-l border-current/20 pl-4"><p className="text-xs opacity-80 font-bold">OWED TO ME</p><p data-testid="receivable-total" className="text-2xl font-bold tabular-nums mt-1 break-all">{money(outstanding("lent"))}</p><p className="text-xs opacity-80 mt-1">Left to collect</p></div></div>
        <p className="text-xs opacity-70">Record a payment to reduce a loan. Debt totals stay separate from your money.</p>
      </section>
      {error && <p role="alert" className="retro-box p-3 text-sm">{error}<button onClick={refresh} className="retro-btn-secondary px-3 ml-2">Retry</button></p>}
      <div className="retro-box p-3">
        <div role="group" aria-label="Filter by direction" className="grid grid-cols-3 gap-2">{([["all", "All"], ["borrowed", "I Owe"], ["lent", "Owed to Me"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={directionFilter === value} onClick={() => setDirectionFilter(value)} className={`${directionFilter === value ? "retro-btn" : "retro-btn-secondary"} px-1 py-1.5 text-[10px] sm:text-xs font-mono-retro`}>{label}</button>)}</div>
      </div>
      <div role="group" aria-label="Filter loans" className="grid grid-cols-3 gap-2">{([['active','Active'],['cleared','Cleared'],['all','All']] as const).map(([value,label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)} className={`${filter === value ? "retro-btn" : "retro-btn-secondary"} px-1 py-2 text-[10px] sm:text-xs font-mono-retro flex-col gap-1 min-w-0`}><span>{label}</span><span className="opacity-75">({baseFiltered.filter(l => matchesStatus(l,value)).length})</span></button>)}</div>
      {loading ? <p className="retro-box p-6 font-mono-retro text-sm">Loading loans…</p> : !shown.length ? hasFilters ? <div className="retro-box p-8 text-center space-y-3"><h2 className="font-mono-retro font-bold">No matching loans</h2><p className="text-sm opacity-70">Try clearing your direction filter.</p><button type="button" onClick={() => setDirectionFilter("all")} className="retro-btn-secondary px-4 text-xs font-mono-retro">CLEAR FILTERS</button></div> : <div className="retro-box p-8 text-center space-y-3"><HandCoins className="mx-auto opacity-50" size={36} /><h2 className="font-mono-retro font-bold">{filter === "cleared" ? "No cleared loans yet" : filter === "active" && loans.some(l => loanDirection(l.details) === "borrowed") ? "All paid up!" : "No loans here yet"}</h2><p className="text-sm opacity-70">{filter === "active" && loans.some(l => loanDirection(l.details) === "borrowed") ? "Your repayment history is in Cleared." : "Add a loan to start keeping track."}</p></div> : <div className="space-y-4">{shown.map(loan => <article key={loan._id} data-loan-id={loan._id} className="retro-box p-4 space-y-3">
        <div className="flex justify-between gap-3"><div className="min-w-0"><h2 className="font-mono-retro font-bold break-words">{loan.details.lender}</h2><p className="font-mono-retro text-[10px] font-bold opacity-70 mt-1">{loanDirection(loan.details) === "lent" ? "LENT" : "BORROWED"}</p><p className="text-xs opacity-60 mt-1">{loanDirection(loan.details) === "lent" ? "Lent" : "Borrowed"} {dateLabel(loan.date)}</p></div><span className={`self-start text-[10px] font-mono-retro font-bold px-2 py-1 rounded-sm ${loan.date > localDate() ? "bg-orange-600/15 text-orange-800 dark:text-orange-300" : loan.remaining === 0 ? "bg-green-700/15 text-green-700 dark:text-green-300" : "bg-orange-600/15 text-orange-800 dark:text-orange-300"}`}>{loan.date > localDate() ? "UPCOMING" : loan.remaining === 0 ? "CLEARED" : "ACTIVE"}</span></div>
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={() => setForm({ mode: "edit", loan })} aria-label={`Edit loan for ${loan.details.lender}`} className="retro-btn-secondary px-2 text-[10px] font-mono-retro gap-1"><Pencil size={13} /> EDIT</button>
          <button type="button" onClick={() => setDeleting(loan)} aria-label={`Delete loan for ${loan.details.lender}`} className="retro-btn-danger px-2 text-[10px] font-mono-retro gap-1"><Trash2 size={13} /> DELETE LOAN</button>
        </div>
        {loan.details.note && <p className="text-sm opacity-75 break-words">{loan.details.note}</p>}
        {loan.details.received === false && <p className="text-xs opacity-60">{loanDirection(loan.details) === "lent" ? "Existing receivable" : "Existing debt"} · available balance unchanged</p>}
        <div className="font-mono-retro"><p className="text-[10px] opacity-60">{loanDirection(loan.details) === "lent" ? "LEFT TO RECEIVE" : "LEFT TO REPAY"}</p><p className="font-bold text-xl break-all tabular-nums">{money(loan.remaining)}</p><p className="text-[11px] opacity-70 mt-1 break-words">{money(loan.paid)} repaid of {money(loan.amount)}</p></div>
        <div className="h-1.5 bg-current/10 overflow-hidden rounded-full" role="progressbar" aria-label={`Repayment progress for ${loan.details.lender}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={loan.amount > 0 ? Math.min(100, Math.round(loan.paid / loan.amount * 100)) : 0}><div className="h-full bg-green-600 dark:bg-green-400 rounded-full" style={{width: `${loan.amount > 0 ? Math.min(100, loan.paid / loan.amount * 100) : 0}%`}} /></div>
        {loan.credit > 0 && <p role="status" className="text-xs">Repayments exceed this loan by {money(loan.credit)}. Check payments made on other devices.</p>}
        {loan.date <= localDate() && <div className={`grid gap-2 ${loan.remaining > 0 ? "grid-cols-2" : "grid-cols-1"}`}>
          {loan.remaining > 0 && <button className="retro-btn-secondary w-full text-xs font-mono-retro" onClick={() => setForm({ mode: "repay", loan })}>{loanDirection(loan.details) === "lent" ? "COLLECT PAYMENT" : "REPAY / CLEAR LOAN"}</button>}
          <button className="retro-btn-secondary w-full text-xs font-mono-retro flex items-center justify-center gap-1" onClick={() => setForm({ mode: "addMore", loan })}><Plus size={14} /> {loanDirection(loan.details) === "lent" ? "LEND MORE" : "BORROW MORE"}</button>
        </div>}
        {loan.additions.length > 0 && <details className="border-t border-current/15 pt-2"><summary className="text-xs font-mono-retro cursor-pointer py-1 flex items-center justify-between">ADDED HISTORY ({loan.additions.length}) <ChevronDown size={14} /></summary><ul className="mt-2 space-y-2">{loan.additions.map(a => { const aDetails = loanDetails(a); return <li key={a._id} className="flex items-center justify-between gap-2 text-xs"><div className="min-w-0"><span>{dateLabel(a.date)}</span><span className="opacity-60 ml-2">{aDetails?.received === false ? "Existing balance unchanged" : walletLabel(paymentSource(a), false, entryMfsProvider(a))}</span>{aDetails?.note && <span className="block text-[11px] opacity-70 truncate">{aDetails.note}</span>}</div><div className="flex items-center gap-1.5 shrink-0"><span className="font-mono-retro font-bold">{money(a.amount)}</span><button type="button" onClick={() => setForm({ mode: "editAddition", loan, entry: a })} aria-label={`Edit added amount of ${money(a.amount)} on ${dateLabel(a.date)}`} className="retro-btn-secondary p-1 min-h-[26px] min-w-[26px] flex items-center justify-center"><Pencil size={12} /></button><button type="button" onClick={() => setDeletingEntry({ kind: "addition", loan, entry: a })} aria-label={`Delete added amount of ${money(a.amount)} on ${dateLabel(a.date)}`} className="retro-btn-danger p-1 min-h-[26px] min-w-[26px] flex items-center justify-center"><Trash2 size={12} /></button></div></li>; })}</ul></details>}
        {loan.payments.length > 0 && <details className="border-t border-current/15 pt-2"><summary className="text-xs font-mono-retro cursor-pointer py-1 flex items-center justify-between">REPAYMENT HISTORY ({loan.payments.length}) <ChevronDown size={14} /></summary><ul className="mt-2 space-y-2">{loan.payments.map(p => { const pDetails = loanDetails(p); return <li key={p._id} className="flex items-center justify-between gap-2 text-xs"><div className="min-w-0"><span>{dateLabel(p.date)}</span><span className="opacity-60 ml-2">{walletLabel(paymentSource(p), false, entryMfsProvider(p))}</span>{pDetails?.note && <span className="block text-[11px] opacity-70 truncate">{pDetails.note}</span>}</div><div className="flex items-center gap-1.5 shrink-0"><span className="font-mono-retro font-bold">{money(p.amount)}</span><button type="button" onClick={() => setForm({ mode: "editPayment", loan, entry: p })} aria-label={`Edit payment of ${money(p.amount)} on ${dateLabel(p.date)}`} className="retro-btn-secondary p-1 min-h-[26px] min-w-[26px] flex items-center justify-center"><Pencil size={12} /></button><button type="button" onClick={() => setDeletingEntry({ kind: "payment", loan, entry: p })} aria-label={`Delete payment of ${money(p.amount)} on ${dateLabel(p.date)}`} className="retro-btn-danger p-1 min-h-[26px] min-w-[26px] flex items-center justify-center"><Trash2 size={12} /></button></div></li>; })}</ul></details>}
      </article>)}</div>}
      <p className="text-xs opacity-60 leading-relaxed">Existing “Loan received” entries appear here automatically. Cleared loans stay in your history.</p>
    </main>
    <BottomNav onOpenAddExpense={() => setExpenseOpen(true)} />
    <ExpenseModal isOpen={expenseOpen} onClose={() => setExpenseOpen(false)} onSuccess={refresh} categories={categories} />
    <DeleteConfirmModal isOpen={!!deleting} title="DELETE LOAN" message={`Delete the loan for ${deleting?.details.lender ?? ""}, ${deleting?.additions.length ?? 0} added entries, and all ${deleting?.payments.length ?? 0} linked payments? Their cash entries will also be removed and your available balance recalculated. This cannot be undone.`} loading={deleteBusy} onClose={() => setDeleting(null)} onConfirm={removeLoan} />
    <DeleteConfirmModal isOpen={!!deletingEntry} title={deletingEntry?.kind === "addition" ? "DELETE ADDED AMOUNT" : "DELETE PAYMENT"} message={`Delete the ${deletingEntry ? money(deletingEntry.entry.amount) : ""} ${deletingEntry?.kind === "addition" ? "added entry" : "payment"} on ${deletingEntry ? dateLabel(deletingEntry.entry.date) : ""} for ${deletingEntry?.loan.details.lender ?? ""}? Your wallet balance and remaining loan amount will be recalculated.`} loading={deleteBusy} onClose={() => setDeletingEntry(null)} onConfirm={removeEntry} />
    {form && <LoanForm key={form === "add" ? "add" : `${form.mode}-${form.loan._id}-${"entry" in form ? form.entry._id : ""}`} mode={form === "add" ? "add" : form.mode} loan={form === "add" ? undefined : form.loan} entry={form !== "add" && "entry" in form ? form.entry : undefined} initialDirection="borrowed" onClose={() => setForm(null)} onSelectEntry={(mode, loan, entry) => setForm({ mode, loan, entry })} onSuccess={async shouldActivate => { if (shouldActivate) setFilter("active"); await refresh(); }} />}
  </div>;
}

function LoanForm({ mode, loan, entry, initialDirection, onClose, onSelectEntry, onSuccess }: { mode: "add" | "edit" | "repay" | "addMore" | "editAddition" | "editPayment"; loan?: LoanSummary; entry?: ExpenseItem; initialDirection: LoanDirection; onClose: () => void; onSelectEntry: (mode: "editAddition" | "editPayment", loan: LoanSummary, entry: ExpenseItem) => void; onSuccess: (activate?: boolean) => Promise<void> }) {
  const isEdit = mode === "edit" && !!loan;
  const isRepay = mode === "repay" && !!loan;
  const isAddMore = mode === "addMore" && !!loan;
  const isEditAddition = mode === "editAddition" && !!loan && !!entry;
  const isEditPayment = mode === "editPayment" && !!loan && !!entry;
  const isPaymentMode = isRepay || isEditPayment;
  const entryDetails = entry ? loanDetails(entry) : null;
  const canChangeDirection = mode === "add" || (isEdit && loan.payments.length === 0 && loan.additions.length === 0);
  const [direction, setDirection] = useState<LoanDirection>(() => loan ? loanDirection(loan.details) : initialDirection);
  const lent = direction === "lent";
  const [full, setFull] = useState(false);
  const [amount, setAmount] = useState(() => isEdit ? String(loan.principalAmount) : (isEditAddition || isEditPayment) ? String(entry.amount) : "");
  const [lender, setLender] = useState(() => isEdit ? loan.details.lender : "");
  const [received, setReceived] = useState(() => isEdit ? loan.details.received !== false : isEditAddition ? entryDetails?.received !== false : true);
  const [source, setSource] = useState<PaymentSource>(() => (isEditAddition || isEditPayment) ? paymentSource(entry) : loan ? paymentSource(loan) : "cash");
  const [mfsProvider, setMfsProvider] = useState<MfsProvider>(() => (isEditAddition || isEditPayment) ? (entryDetails?.mfsProvider ?? "bKash") : (loan?.details.mfsProvider ?? "bKash"));
  const [note, setNote] = useState(() => isEdit ? loan.details.note : (isEditAddition || isEditPayment) ? (entryDetails?.note ?? "") : "");
  const [date, setDate] = useState(() => isEdit ? loan.date : (isEditAddition || isEditPayment) ? entry.date : localDate());
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  useModal(true, onClose, busy);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (submitting.current) return;
    submitting.current = true; setBusy(true); setError("");
    try {
      if (isRepay) await repayLoan(loan._id, full ? loan.remaining : Number(amount), date, note, source, source === "mfs" ? mfsProvider : undefined);
      else if (isAddMore) await addToLoan(loan._id, { amount: Number(amount), date, note, received, source, ...(source === "mfs" ? { mfsProvider } : {}) });
      else if (isEditAddition) await updateLoanAddition(entry._id, { amount: Number(amount), date, note, received, source, ...(source === "mfs" ? { mfsProvider } : {}) });
      else if (isEditPayment) await updateLoanPayment(entry._id, { amount: Number(amount), date, note, source, ...(source === "mfs" ? { mfsProvider } : {}) });
      else if (isEdit) await updateLoan(loan._id, { lender, amount: Number(amount), date, note, received, direction, source, ...(source === "mfs" ? { mfsProvider } : {}) });
      else await addLoan({ lender, amount: Number(amount), date, note, received, direction, source, ...(source === "mfs" ? { mfsProvider } : {}) });
      await onSuccess(!isRepay); onClose();
    } catch (e) { setError(errorMessage(e)); }
    finally { submitting.current = false; setBusy(false); }
  };
  const switchToChildEntry = async (childMode: "editAddition" | "editPayment", childEntry: ExpenseItem) => {
    if (!isEdit || submitting.current) return;
    const isDirty = lender.trim() !== loan.details.lender || Number(amount) !== loan.principalAmount || date !== loan.date || note !== loan.details.note || received !== (loan.details.received !== false) || direction !== loanDirection(loan.details) || source !== paymentSource(loan) || (source === "mfs" && mfsProvider !== (loan.details.mfsProvider ?? "bKash"));
    if (!isDirty) { onSelectEntry(childMode, loan, childEntry); return; }
    submitting.current = true; setBusy(true); setError("");
    try {
      await updateLoan(loan._id, { lender, amount: Number(amount), date, note, received, direction, source, ...(source === "mfs" ? { mfsProvider } : {}) });
      const updated = loanSummaries(await getTransactions(undefined, true), localDate()).find(l => l._id === loan._id);
      await onSuccess(false);
      if (updated) {
        const refreshedChild = [...updated.additions, ...updated.payments].find(e => e._id === childEntry._id) ?? childEntry;
        onSelectEntry(childMode, updated, refreshedChild);
      }
    } catch (e) { setError(errorMessage(e)); }
    finally { submitting.current = false; setBusy(false); }
  };
  const today = localDate();
  const titleText = isRepay ? (lent ? "RECORD PAYMENT" : "REPAY LOAN") : isEditPayment ? "EDIT REPAYMENT" : isAddMore ? (lent ? "LEND MORE" : "BORROW MORE") : isEditAddition ? "EDIT ADDED AMOUNT" : isEdit ? "EDIT LOAN" : "ADD LOAN";
  const otherPaid = isEditPayment ? loan.payments.filter(p => p._id !== entry._id && p.date <= today).reduce((s, p) => s + Math.round(p.amount * 100), 0) / 100 : 0;
  const maxRepay = isEditPayment ? Math.max(0.01, Math.round((loan.amount - otherPaid) * 100) / 100) : isRepay ? loan.remaining : 999999999.99;
  const addedTotal = isEdit ? loan.additions.filter(a => a.date <= today).reduce((s, a) => s + Math.round(a.amount * 100), 0) / 100 : 0;
  const otherAdded = isEditAddition ? loan.additions.filter(a => a._id !== entry._id && a.date <= today).reduce((s, a) => s + Math.round(a.amount * 100), 0) / 100 : 0;
  const minAmount = isEdit ? Math.max(0.01, Math.round((loan.paid - addedTotal) * 100) / 100) : isEditAddition ? Math.max(0.01, Math.round((loan.paid - loan.principalAmount - otherAdded) * 100) / 100) : 0.01;
  const liveEditTotal = isEdit ? (Math.round((Number.isFinite(Number(amount)) ? Number(amount) : 0) * 100) + Math.round(addedTotal * 100)) / 100 : 0;
  const earliestChild = isEdit ? [...loan.additions, ...loan.payments].map(e => e.date).sort()[0] : undefined;
  const maxDate = isEdit && earliestChild && earliestChild < today ? earliestChild : today;
  return <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4 py-6"><section role="dialog" aria-modal="true" aria-labelledby="loan-form-title" className="retro-box-lg p-5 w-full max-w-md max-h-[90dvh] overflow-y-auto">
    <div className="flex items-center justify-between gap-2 mb-4"><h2 id="loan-form-title" className="font-mono-retro font-bold">{titleText}</h2><button type="button" aria-label="Close loan form" disabled={busy} onClick={onClose} className="retro-btn-secondary p-2"><X size={18}/></button></div>
    <form onSubmit={submit} className="space-y-4">
      {canChangeDirection && <div role="group" aria-label="Loan type" className="grid grid-cols-2 gap-2">{([['borrowed','Borrowed','I received money'],['lent','Lent','I gave money']] as const).map(([value,title,description]) => <button key={value} type="button" disabled={busy} aria-label={title} aria-pressed={direction === value} onPointerDown={event => event.preventDefault()} onClick={() => { setDirection(value); setError(""); }} className={`${direction === value ? "retro-btn" : "retro-btn-secondary"} flex-col gap-1 py-3 text-xs`}><span className="font-bold">{title}</span><span className="text-[10px]">{description}</span></button>)}</div>}
      {(isRepay || isAddMore || isEditAddition || isEditPayment) ? <><p className="text-sm break-words">{loan.details.lender} · {money(loan.remaining)} remaining</p>{isRepay && <div className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={!full} disabled={busy} onClick={() => setFull(false)} className={`${!full ? "retro-btn" : "retro-btn-secondary"} text-xs`}>PARTIAL PAYMENT</button><button type="button" aria-pressed={full} disabled={busy} onClick={() => setFull(true)} className={`${full ? "retro-btn" : "retro-btn-secondary"} text-xs`}>CLEAR IN FULL</button></div>}</> : <label className="block text-xs font-mono-retro">{lent ? "Person I lent to" : "Lender / borrowed from"}<input autoFocus required maxLength={80} disabled={busy} value={lender} onChange={e => setLender(e.target.value)} placeholder="Person, bank or organization" className="retro-input w-full mt-2" /></label>}
      {!isPaymentMode && <label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={!received} onChange={e => setReceived(!e.target.checked)} disabled={busy} className="mt-0.5" /><span>{lent ? "Existing receivable only" : "Existing debt only"}<span className="block opacity-80 mt-1">{lent ? "Already lent earlier." : "Already received earlier."} Leave balances unchanged.</span></span></label>}
      {(isPaymentMode || received) && <PaymentSourcePicker value={source} onChange={setSource} mfsProvider={mfsProvider} onMfsChange={setMfsProvider} income={isPaymentMode ? lent : !lent} label={isPaymentMode ? lent ? "RECEIVE INTO" : "PAY FROM" : lent ? "SOURCE OF FUNDS" : "ADD TO"} balanceLabels disabled={busy} />}
      <label className="block text-xs font-mono-retro">{isEdit ? `Initial amount (৳) · Total ${money(liveEditTotal)}` : "Amount (৳)"}<input autoFocus={isRepay || isAddMore || isEditAddition || isEditPayment} type="number" required min={minAmount} max={maxRepay} step="0.01" value={isRepay && full ? loan.remaining : amount} onChange={e => setAmount(e.target.value)} disabled={busy || (isRepay && full)} className="retro-input w-full mt-2" /></label>
      <label className="block text-xs font-mono-retro">{isPaymentMode ? lent ? "Payment received date" : "Repayment date" : lent ? "Lending date" : "Borrowing date"}<input type="date" required min={isRepay || isAddMore || isEditAddition || isEditPayment ? loan?.date : undefined} max={maxDate} value={date} disabled={busy} onChange={e => setDate(e.target.value)} className="retro-input w-full mt-2" /></label>
      <label className="block text-xs font-mono-retro">Note (optional)<textarea maxLength={150} rows={2} value={note} disabled={busy} onChange={e => setNote(e.target.value)} className="retro-input w-full mt-2" /></label>
      <p className="text-xs opacity-80">{isPaymentMode ? `${isRepay && full ? money(loan.remaining) : "This payment"} will be ${lent ? "added to" : "deducted from"} your ${walletLabel(source, false, source === "mfs" ? mfsProvider : undefined)} balance.` : received ? `This amount will be ${lent ? "deducted from" : "added to"} your ${walletLabel(source, false, source === "mfs" ? mfsProvider : undefined)} balance.` : `Only the ${lent ? "receivable" : "debt"} is recorded. Your balances will not change.`}</p>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <button type="submit" disabled={busy} className="retro-btn w-full text-xs flex items-center justify-center gap-2"><Check size={16}/>{busy ? "SAVING…" : isRepay ? full ? lent ? "CONFIRM FULL PAYMENT" : "CONFIRM FULL REPAYMENT" : lent ? "SAVE PAYMENT RECEIVED" : "SAVE REPAYMENT" : isAddMore ? lent ? "SAVE LENT AMOUNT" : "SAVE BORROWED AMOUNT" : (isEdit || isEditAddition || isEditPayment) ? "SAVE CHANGES" : lent ? "SAVE LENDING" : "SAVE LOAN"}</button>
      {isEdit && (loan.additions.length > 0 || loan.payments.length > 0) && (
        <div className="border-t border-current/20 pt-3 space-y-2">
          <p className="text-[11px] font-mono-retro font-bold opacity-80">OTHER ENTRIES IN THIS LOAN</p>
          {loan.additions.map(a => (
            <div key={a._id} className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate">{dateLabel(a.date)} · Added {money(a.amount)}</span>
              <button type="button" disabled={busy} onClick={() => void switchToChildEntry("editAddition", a)} className="retro-btn-secondary px-2 py-1 text-[10px] font-mono-retro shrink-0">EDIT</button>
            </div>
          ))}
          {loan.payments.map(p => (
            <div key={p._id} className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate">{dateLabel(p.date)} · Repaid {money(p.amount)}</span>
              <button type="button" disabled={busy} onClick={() => void switchToChildEntry("editPayment", p)} className="retro-btn-secondary px-2 py-1 text-[10px] font-mono-retro shrink-0">EDIT</button>
            </div>
          ))}
        </div>
      )}
    </form>
  </section></div>;
}
