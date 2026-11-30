"use client";

import React, { useState } from "react";
import { X, Target } from "lucide-react";
import type { CategoryType } from "@/components/ExpenseModal";
import CategoryIcon from "@/components/CategoryIcon";
import { writeBudgets, type BudgetConfig } from "@/lib/budgets";
import { useModal } from "@/lib/use-modal";

interface BudgetModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  categories: CategoryType[];
  initialConfig: BudgetConfig;
  onSaved: (config: BudgetConfig) => void;
}

export default function BudgetModal(props: BudgetModalProps) {
  return props.isOpen ? <BudgetForm {...props} /> : null;
}

function BudgetForm({ isOpen, onClose, userId, categories, initialConfig, onSaved }: BudgetModalProps) {
  const [monthly, setMonthly] = useState(() => (initialConfig.monthlyLimit ? initialConfig.monthlyLimit.toString() : ""));
  const [catValues, setCatValues] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const c of categories) {
      const v = initialConfig.categoryLimits[c._id];
      if (v) out[c._id] = v.toString();
    }
    return out;
  });
  const [error, setError] = useState("");
  useModal(isOpen, onClose, false);

  function parseLimit(raw: string, label: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    const cents = Math.round(n * 100);
    if (!Number.isFinite(n) || cents < 0 || cents > 99999999999 || Math.abs(n * 100 - cents) > 0.0001) {
      throw new Error(`Enter a valid amount for ${label} (up to two decimal places).`);
    }
    return cents === 0 ? null : cents / 100;
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const monthlyLimit = parseLimit(monthly, "Monthly Limit");
      const categoryLimits: Record<string, number> = {};
      for (const c of categories) {
        const val = parseLimit(catValues[c._id] ?? "", c.name);
        if (val !== null) categoryLimits[c._id] = val;
      }
      const next: BudgetConfig = { monthlyLimit, categoryLimits };
      writeBudgets(userId, next);
      onSaved(next);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save budgets.");
    }
  }

  function clearAll() {
    const empty: BudgetConfig = { monthlyLimit: null, categoryLimits: {} };
    writeBudgets(userId, empty);
    onSaved(empty);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs px-4 py-6" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Set monthly budgets"
        className="retro-box-lg p-5 w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b-2 border-current/20 pb-3 mb-4 shrink-0">
          <h2 className="font-mono-retro font-bold text-sm flex items-center gap-2">
            <Target className="w-4 h-4" />
            <span>MONTHLY BUDGETS</span>
          </h2>
          <button type="button" aria-label="Close budgets" onClick={onClose} className="retro-btn-secondary p-2">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit} className="flex flex-col flex-1 min-h-0 space-y-4">
          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            {error && <p role="alert" className="text-xs text-red-700 dark:text-red-300 border border-red-700 p-2">{error}</p>}

            <label className="block font-mono-retro text-xs font-bold">
              OVERALL MONTHLY LIMIT (৳)
              <input
                type="number"
                inputMode="decimal"
                aria-label="Overall monthly limit"
                min="0"
                max="999999999.99"
                step="0.01"
                placeholder="No limit"
                autoFocus
                value={monthly}
                onChange={(e) => setMonthly(e.target.value)}
                className="retro-input w-full mt-2 font-mono-retro text-base font-bold"
              />
            </label>

            <div className="space-y-2">
              <p className="font-mono-retro text-xs font-bold">CATEGORY LIMITS (OPTIONAL)</p>
              <div className="space-y-2">
                {categories.map((cat) => (
                  <div key={cat._id} className="flex items-center justify-between gap-3 retro-box p-2.5">
                    <span className="flex items-center gap-2 text-xs font-mono-retro flex-1 min-w-0">
                      <CategoryIcon icon={cat.icon} className="w-5 h-5" />
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      aria-label={`${cat.name} monthly limit`}
                      min="0"
                      max="999999999.99"
                      step="0.01"
                      placeholder="—"
                      value={catValues[cat._id] ?? ""}
                      onChange={(e) => setCatValues((prev) => ({ ...prev, [cat._id]: e.target.value }))}
                      className="retro-input !w-28 py-1 px-2 text-xs text-right font-mono-retro shrink-0"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex gap-2 pt-2 border-t-2 border-current/20 shrink-0">
            <button type="button" onClick={clearAll} className="retro-btn-secondary px-3 font-mono-retro text-xs">
              CLEAR
            </button>
            <button type="button" onClick={onClose} className="retro-btn-secondary flex-1 font-mono-retro text-xs">
              CANCEL
            </button>
            <button type="submit" className="retro-btn flex-1 font-mono-retro text-xs">
              SAVE BUDGETS
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
