"use client";

import React, { useRef, useState } from "react";
import { ArrowLeftRight, X } from "lucide-react";
import { saveTransfer, localDate, errorMessage } from "@/lib/local-store";
import { MFS_PROVIDERS, transferDetails, transferNoteCapacity, walletLabel, type MfsProvider, type PaymentSource } from "@/lib/wallet";
import { useModal } from "@/lib/use-modal";
import type { ExpenseItem } from "@/components/ExpenseModal";

interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  editingTransfer?: ExpenseItem | null;
}

const WALLETS: readonly [PaymentSource, string][] = [
  ["cash", "Cash"],
  ["bank", "Bank / Card"],
  ["mfs", "MFS"],
];

export default function TransferModal(props: TransferModalProps) {
  return props.isOpen ? <TransferForm {...props} /> : null;
}

function TransferForm({ isOpen, onClose, onSuccess, editingTransfer }: TransferModalProps) {
  const existing = editingTransfer ? transferDetails(editingTransfer.note) : null;
  const [from, setFrom] = useState<PaymentSource>(() => existing?.from ?? "bank");
  const [to, setTo] = useState<PaymentSource>(() => existing?.to ?? "cash");
  const [fromMfs, setFromMfs] = useState<MfsProvider>(() => existing?.fromMfs ?? "bKash");
  const [toMfs, setToMfs] = useState<MfsProvider>(() => existing?.toMfs ?? "bKash");
  const [amount, setAmount] = useState(() => editingTransfer?.amount.toString() ?? "");
  const [date, setDate] = useState(() => editingTransfer?.date ?? localDate());
  const [note, setNote] = useState(() => existing?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  useModal(isOpen, onClose, busy);

  const remaining = transferNoteCapacity(from, to, note, fromMfs, toMfs);
  const fromLabel = walletLabel(from, false, from === "mfs" ? fromMfs : undefined);
  const toLabel = walletLabel(to, false, to === "mfs" ? toMfs : undefined);

  function pickFrom(nextFrom: PaymentSource) {
    if (nextFrom === to) {
      if (nextFrom === "mfs") {
        if (fromMfs === toMfs) setToMfs(fromMfs === "bKash" ? "Nagad" : "bKash");
      } else {
        setTo(from);
      }
    }
    setFrom(nextFrom);
    setError("");
  }
  function pickTo(nextTo: PaymentSource) {
    if (nextTo === from) {
      if (nextTo === "mfs") {
        if (fromMfs === toMfs) setToMfs(fromMfs === "bKash" ? "Nagad" : "bKash");
      } else {
        setFrom(to);
      }
    }
    setTo(nextTo);
    setError("");
  }
  function pickFromMfs(next: MfsProvider) {
    if (from === "mfs" && to === "mfs" && next === toMfs) setToMfs(fromMfs === next ? (next === "bKash" ? "Nagad" : "bKash") : fromMfs);
    setFromMfs(next);
    setError("");
  }
  function pickToMfs(next: MfsProvider) {
    if (from === "mfs" && to === "mfs" && next === fromMfs) setFromMfs(toMfs === next ? (next === "bKash" ? "Nagad" : "bKash") : toMfs);
    setToMfs(next);
    setError("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await saveTransfer({ amount: Number(amount), from, to, date, note, ...(from === "mfs" ? { fromMfs } : {}), ...(to === "mfs" ? { toMfs } : {}) }, editingTransfer?._id);
      onSuccess();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs px-4 py-6">
      <section role="dialog" aria-modal="true" aria-label={editingTransfer ? "Edit wallet transfer" : "Wallet transfer"} className="retro-box-lg p-5 w-full max-w-md max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 border-b-2 border-current/20 pb-3 mb-4">
          <h2 className="font-mono-retro font-bold text-sm flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4" />
            <span>{editingTransfer ? "EDIT TRANSFER" : "WALLET TRANSFER"}</span>
          </h2>
          <button type="button" aria-label="Close transfer" disabled={busy} onClick={onClose} className="retro-btn-secondary p-2">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <span className="block font-mono-retro text-xs font-bold">FROM WALLET</span>
            <div role="group" aria-label="Transfer from wallet" className="grid grid-cols-3 gap-2">
              {WALLETS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  disabled={busy}
                  aria-pressed={from === id}
                  onClick={() => pickFrom(id)}
                  className={`${from === id ? "retro-btn" : "retro-btn-secondary"} py-2 px-1 text-xs font-mono-retro`}
                >
                  {label}
                </button>
              ))}
            </div>
            {from === "mfs" && (
              <label className="block font-mono-retro text-[11px] font-bold">
                FROM MFS SERVICE
                <select aria-label="From MFS provider" value={fromMfs} onChange={(e) => pickFromMfs(e.target.value as MfsProvider)} disabled={busy} className="retro-input w-full mt-1 py-1.5 text-xs font-normal">
                  {MFS_PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
            )}
          </div>

          <div className="space-y-2">
            <span className="block font-mono-retro text-xs font-bold">TO WALLET</span>
            <div role="group" aria-label="Transfer to wallet" className="grid grid-cols-3 gap-2">
              {WALLETS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  disabled={busy}
                  aria-pressed={to === id}
                  onClick={() => pickTo(id)}
                  className={`${to === id ? "retro-btn" : "retro-btn-secondary"} py-2 px-1 text-xs font-mono-retro`}
                >
                  {label}
                </button>
              ))}
            </div>
            {to === "mfs" && (
              <label className="block font-mono-retro text-[11px] font-bold">
                TO MFS SERVICE
                <select aria-label="To MFS provider" value={toMfs} onChange={(e) => pickToMfs(e.target.value as MfsProvider)} disabled={busy} className="retro-input w-full mt-1 py-1.5 text-xs font-normal">
                  {MFS_PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 items-end">
            <label className="block min-w-0 font-mono-retro text-xs font-bold">
              AMOUNT (৳)
              <input
                type="number"
                inputMode="decimal"
                aria-label="Transfer amount"
                required
                min="0.01"
                max="999999999.99"
                step="0.01"
                placeholder="0.00"
                autoFocus
                disabled={busy}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="retro-input w-full min-w-0 mt-2 !h-[52px] box-border font-mono-retro text-lg font-bold"
              />
            </label>
            <label className="block min-w-0 font-mono-retro text-xs font-bold">
              DATE
              <input
                type="date"
                aria-label="Transfer date"
                required
                disabled={busy}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="retro-input w-full min-w-0 mt-2 !h-[52px] box-border text-xs"
              />
            </label>
          </div>

          <label className="block font-mono-retro text-xs font-bold">
            NOTE <span className="font-normal opacity-80">(OPTIONAL)</span>
            <input
              type="text"
              aria-label="Transfer note"
              aria-invalid={remaining < 0}
              maxLength={500}
              placeholder="e.g. ATM withdrawal, bank deposit"
              disabled={busy}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="retro-input w-full mt-2 text-sm font-normal"
            />
            <span className="block text-[10px] font-normal mt-1 opacity-80">
              {remaining < 0 ? `Shorten by ${-remaining} storage characters` : `${remaining} storage characters left`}
            </span>
          </label>

          <p className="text-xs opacity-80">
            Moves money from <strong>{fromLabel}</strong> to <strong>{toLabel}</strong>. Your total available money and income/expense reports stay unchanged.
          </p>

          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}

          <div className="flex gap-3">
            <button type="button" onClick={onClose} disabled={busy} className="retro-btn-secondary flex-1 font-mono-retro text-xs">
              CANCEL
            </button>
            <button type="submit" disabled={busy || remaining < 0} className="retro-btn flex-1 font-mono-retro text-xs">
              {busy ? "SAVING..." : editingTransfer ? "UPDATE TRANSFER" : "SAVE TRANSFER"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
