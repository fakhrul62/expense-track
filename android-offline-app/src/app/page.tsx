"use client";
import Link from "next/link";
import { MFS_PROVIDERS, moneyDetails, paymentSource, transferDetails, walletLabel, type MfsProvider } from "@/lib/wallet";
import { loanDetails, transactionNote } from "@/lib/loan-ledger";
import { savingDetails } from "@/lib/savings-ledger";
import { isIncomeCategory, incomeLabel } from "@/lib/income";


import { initializeStore, getCategories, getExpenses, getTransactions, getIncomeCategories, getBalance, deleteExpense, localDate, errorMessage } from "@/lib/local-store";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import Navbar from "@/components/Navbar";
import BottomNav from "@/components/BottomNav";
import ExpenseModal, { CategoryType, ExpenseItem } from "@/components/ExpenseModal";
import TransferModal from "@/components/TransferModal";
import BudgetModal from "@/components/BudgetModal";
import CategoryIcon from "@/components/CategoryIcon";
import DeleteConfirmModal from "@/components/DeleteConfirmModal";
import { computeBudgetSummary, readBudgets, type BudgetConfig } from "@/lib/budgets";
import { useModal } from "@/lib/use-modal";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus,
  Calendar,
  Edit2,
  Trash2,
  Copy,
  ArrowLeftRight,
  Target,
  ChevronLeft,
  ChevronRight,
  List,
  LayoutGrid,
  Search,
  X,
} from "lucide-react";

export default function DashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const [incomeMode, setIncomeMode] = useState(false);
  const [incomeCategories, setIncomeCategories] = useState<CategoryType[]>([]);
  const [balance, setBalance] = useState<{ cash: number; bank: number; mfs: number; available: number; mfsProviders: Partial<Record<MfsProvider, number>> }>({ cash: 0, bank: 0, mfs: 0, available: 0, mfsProviders: {} });
  const [isBalanceModalOpen, setIsBalanceModalOpen] = useState(false);
  useModal(isBalanceModalOpen, () => setIsBalanceModalOpen(false), false);
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [categories, setCategories] = useState<CategoryType[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const [error, setError] = useState("");
  const [todayStr, setTodayStr] = useState(() => localDate());
  const [dailyTotal, setDailyTotal] = useState(0);
  const [visibleCount, setVisibleCount] = useState(60);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "expense" | "income">("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "cash" | "bank" | "mfs">("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const requestVersion = useRef(0);
  const [entryView, setEntryView] = useState<"list" | "grid">(() => typeof window !== "undefined" && localStorage.getItem("exptrack-entry-view") === "grid" ? "grid" : "list");
  const changeEntryView = (view: "list" | "grid") => {
    setEntryView(view);
    localStorage.setItem("exptrack-entry-view", view);
  };

  // Month navigation: format "YYYY-MM"
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    return `${yyyy}-${mm}`;
  });

  // Modal states
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [duplicatingExpense, setDuplicatingExpense] = useState<ExpenseItem | null>(null);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [editingTransfer, setEditingTransfer] = useState<ExpenseItem | null>(null);
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [budgetConfig, setBudgetConfig] = useState<BudgetConfig>(() => readBudgets(user?.id));
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const fetchCategories = async () => {
    try {
      setCategories(await getCategories());
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const fetchExpenses = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError("");
    try {
      const today = localDate();
      const [items, todayItems, currentBalance, sources] = await Promise.all([getTransactions(selectedMonth), getExpenses(today.slice(0, 7)), getBalance(), getIncomeCategories()]);
      if (version !== requestVersion.current) return;
      setExpenses(items);
      setBalance(currentBalance);
      setIncomeCategories(sources);
      setTodayStr(today);
      setDailyTotal(todayItems.filter(e => e.date === today).reduce((sum, e) => sum + Math.round(e.amount * 100), 0) / 100);
    } catch (err) {
      if (version === requestVersion.current) setError(errorMessage(err));
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [selectedMonth]);

  useEffect(() => {
    if (user) {
      void initializeStore().then(() => { void fetchCategories(); void fetchExpenses(); }).catch(err => setError(errorMessage(err)));
    }
  }, [user, fetchExpenses]);

  useEffect(() => {
    const refresh = () => { void getCategories().then(setCategories).catch(err => setError(errorMessage(err))); void fetchExpenses(); };
    window.addEventListener("exptrack:cloud-change", refresh);
    return () => window.removeEventListener("exptrack:cloud-change", refresh);
  }, [fetchExpenses]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void fetchExpenses(); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("exptrack:resume", refresh);
    const timer = window.setInterval(() => { if (localDate() !== todayStr) refresh(); }, 30000);
    return () => { document.removeEventListener("visibilitychange", refresh); window.removeEventListener("exptrack:resume", refresh); clearInterval(timer); };
  }, [fetchExpenses, todayStr]);

  const currentMonth = todayStr.slice(0, 7);
  const hasActiveFilters = Boolean(searchQuery.trim()) || typeFilter !== "all" || sourceFilter !== "all" || categoryFilter !== "all";

  const clearFilters = () => {
    setSearchQuery("");
    setTypeFilter("all");
    setSourceFilter("all");
    setCategoryFilter("all");
    setVisibleCount(60);
  };

  const filterCategories = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of [...categories, ...incomeCategories]) {
      map.set(c._id, incomeLabel(c.name));
    }
    for (const item of expenses) {
      if (typeof item.categoryId === "object") {
        map.set(item.categoryId._id, incomeLabel(item.categoryId.name));
      }
    }
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [categories, incomeCategories, expenses]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return expenses.filter((item) => {
      const incoming = isIncomeCategory(item.categoryId);
      const transfer = transferDetails(item.note);
      if (typeFilter === "expense" && (incoming || transfer)) return false;
      if (typeFilter === "income" && (!incoming || transfer)) return false;
      if (sourceFilter !== "all" && (transfer ? transfer.from !== sourceFilter && transfer.to !== sourceFilter : paymentSource(item) !== sourceFilter)) return false;
      const catId = typeof item.categoryId === "string" ? item.categoryId : item.categoryId._id;
      if (categoryFilter !== "all" && catId !== categoryFilter) return false;
      if (q) {
        const catName = typeof item.categoryId === "object" ? incomeLabel(item.categoryId.name).toLowerCase() : "";
        const noteText = (transactionNote(item) ?? "").toLowerCase();
        if (!catName.includes(q) && !noteText.includes(q)) return false;
      }
      return true;
    });
  }, [expenses, searchQuery, typeFilter, sourceFilter, categoryFilter]);

  const budgetSummary = useMemo(
    () => computeBudgetSummary(expenses, categories, budgetConfig, todayStr),
    [expenses, categories, budgetConfig, todayStr],
  );
  const hasBudgets = Boolean(budgetSummary.overall || budgetSummary.perCategory.length);

  const monthlyTotal = useMemo(() => {
    return expenses.reduce((sum, e) => sum + (e.date > todayStr || isIncomeCategory(e.categoryId) || transferDetails(e.note) || savingDetails(e)?.funded === false ? 0 : Math.round(e.amount * 100)), 0) / 100;
  }, [expenses, todayStr]);

  // Group expenses by date (most recent first)
  const groupedExpenses = useMemo(() => {
    const groups: { [date: string]: ExpenseItem[] } = {};
    filteredExpenses.forEach((e) => {
      if (!groups[e.date]) {
        groups[e.date] = [];
      }
      groups[e.date].push(e);
    });

    const sortedDates = Object.keys(groups).sort((a, b) => b.localeCompare(a));
    const visibleIds = new Set(filteredExpenses.slice(0, visibleCount).map(item => item._id));
    return sortedDates.map((date) => {
      const dayTotal = groups[date].reduce((sum, item) => sum + (isIncomeCategory(item.categoryId) || transferDetails(item.note) || savingDetails(item)?.funded === false ? 0 : Math.round(item.amount * 100)), 0) / 100;
      const items = groups[date].filter(item => visibleIds.has(item._id));
      return {
        date,
        items,
        dayTotal,
      };
    }).filter(group => group.items.length > 0);
  }, [filteredExpenses, visibleCount]);

  // Month navigation helpers
  const changeMonth = (direction: -1 | 1) => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const date = new Date(year, month - 1 + direction, 1);
    const newYyyy = date.getFullYear();
    const newMm = String(date.getMonth() + 1).padStart(2, "0");
    setVisibleCount(60);
    setSelectedMonth(`${newYyyy}-${newMm}`);
  };

  const formatMonthTitle = (monthStr: string) => {
    const [yyyy, mm] = monthStr.split("-");
    const date = new Date(Number(yyyy), Number(mm) - 1, 1);
    return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  };

  const formatDateHeader = (dateStr: string) => {
    if (dateStr === todayStr) return "TODAY";

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = localDate(yesterday);
    if (dateStr === yesterdayStr) return "YESTERDAY";

    const date = new Date(dateStr + "T00:00:00");
    return date.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    }).toUpperCase();
  };

  const handleOpenAddExpense = () => {
    setIncomeMode(false);
    setEditingExpense(null);
    setDuplicatingExpense(null);
    setIsExpenseModalOpen(true);
  };

  const handleOpenEditExpense = (expense: ExpenseItem) => {
    setIncomeMode(isIncomeCategory(expense.categoryId));
    setEditingExpense(expense);
    setDuplicatingExpense(null);
    setIsExpenseModalOpen(true);
  };

  const handleOpenDuplicateExpense = (expense: ExpenseItem) => {
    setIncomeMode(isIncomeCategory(expense.categoryId));
    setEditingExpense(null);
    setDuplicatingExpense(expense);
    setIsExpenseModalOpen(true);
  };

  const handleDeleteExpense = async () => {
    if (!deletingExpenseId) return;
    setDeleteLoading(true);
    try {
      await deleteExpense(deletingExpenseId);
      await fetchExpenses();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDeleteLoading(false);
      setDeletingExpenseId(null);
    }
  };

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="retro-box p-6 font-mono-retro text-sm font-bold animate-pulse">
          LOADING EXPTRACK...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col pb-36 md:pb-12 transition-colors duration-250">
      <Navbar onOpenAddExpense={handleOpenAddExpense} />

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 pt-4 pb-12 space-y-5">
        {/* Month Selector Bar */}
        <section className="retro-box month-selector flex items-center justify-between">
          <button
            onClick={() => changeMonth(-1)}
            className="retro-btn-secondary p-2 min-h-[38px] min-w-[38px]"
            title="Previous Month"
            aria-label="Previous Month"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 font-mono-retro font-black text-sm sm:text-base">
            <Calendar className="w-4 h-4 text-[#EA580C] dark:text-[#F97316]" />
            <span>{formatMonthTitle(selectedMonth)}</span>
            {selectedMonth !== currentMonth && (
              <button
                type="button"
                onClick={() => { setVisibleCount(60); setSelectedMonth(currentMonth); }}
                className="retro-btn-secondary px-2 py-0.5 text-[10px] font-mono-retro"
              >
                TODAY
              </button>
            )}
          </div>
          <button
            onClick={() => changeMonth(1)}
            className="retro-btn-secondary p-2 min-h-[38px] min-w-[38px]"
            title="Next Month"
            aria-label="Next Month"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </section>
        <section aria-label="Your balances" className="space-y-3">
          <div className="flex items-center justify-between gap-2"><h2 className="text-xs font-bold uppercase tracking-wider opacity-70">YOUR MONEY</h2><div className="flex items-center gap-2"><button type="button" className="retro-btn-secondary px-3 text-xs flex items-center gap-1" onClick={() => { setEditingTransfer(null); setIsTransferModalOpen(true); }}><ArrowLeftRight className="w-3.5 h-3.5" /> TRANSFER</button><button className="retro-btn px-3 text-xs" onClick={() => { setIncomeMode(true); setEditingExpense(null); setDuplicatingExpense(null); setIsExpenseModalOpen(true); }}>+ ADD MONEY</button></div></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setIsBalanceModalOpen(true)}
              aria-label="View balance breakdown"
              className="retro-box w-full p-4 wallet-card flex items-center justify-between gap-2 cursor-pointer hover:bg-[#FEF08A]/25 dark:hover:bg-[#3F3F46]/40 transition-colors"
            >
              <span className="text-xs font-mono-retro font-bold opacity-80 uppercase shrink-0">TOTAL BALANCE</span>
              <span data-testid="total-balance" className="font-mono-retro font-black text-lg sm:text-xl tabular-nums break-all text-right">
                ৳ {balance.available.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </button>
            <div className="retro-box w-full p-4 wallet-card flex items-center justify-between gap-2">
              <span className="text-xs font-mono-retro font-bold opacity-80 uppercase shrink-0">CASH BALANCE</span>
              <span data-testid="cash-balance" className="font-mono-retro font-black text-lg sm:text-xl tabular-nums break-all text-right">
                ৳ {balance.cash.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </section>
        {error && <div role="alert" className="retro-box p-3 text-sm text-red-700">{error}<button className="retro-btn-secondary ml-2 px-3" onClick={fetchExpenses}>Retry</button></div>}
        {/* Totals Section */}
        <section className="grid grid-cols-2 gap-3 sm:gap-4">
          {/* Daily Total Box */}
          <div className="stat-card retro-box-lg p-4 flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 bg-[#FEF08A] dark:bg-[#854D0E] text-[#1C1917] dark:text-[#FBF7EE] border-b-2 border-l-2 border-[#1C1917] dark:border-[#3F3F46] px-2 py-0.5 font-mono-retro text-[10px] font-bold">
              TODAY
            </div>
            <span className="font-mono-retro text-xs opacity-75 font-bold uppercase tracking-wider mb-2">
              Daily Total
            </span>
            <div className="font-mono-retro font-black text-base sm:text-2xl break-all">
              ৳ {dailyTotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </div>
          </div>

          {/* Monthly Total Box */}
          <div className="stat-card bg-[#1C1917] dark:bg-[#27272A] text-white border-3 border-[#1C1917] dark:border-[#3F3F46] shadow-[4px_4px_0px_0px_#EA580C] dark:shadow-[4px_4px_0px_0px_#F97316] p-4 flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 bg-[#EA580C] dark:bg-[#F97316] text-white border-b-2 border-l-2 border-[#1C1917] dark:border-[#3F3F46] px-2 py-0.5 font-mono-retro text-[10px] font-bold">
              MONTH
            </div>
            <span className="font-mono-retro text-xs text-amber-200/80 font-bold uppercase tracking-wider mb-2">
              Monthly Total
            </span>
            <div className="font-mono-retro font-black text-base sm:text-2xl text-[#FEF08A] break-all">
              ৳ {monthlyTotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </div>
          </div>
        </section>

        {/* Budgets Section */}
        <section aria-label="Monthly budgets" className="retro-box p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono-retro font-bold text-xs flex items-center gap-1.5">
              <Target className="w-4 h-4" />
              <span>BUDGETS</span>
            </h2>
            <button type="button" onClick={() => setIsBudgetModalOpen(true)} className="retro-btn-secondary px-2.5 py-1 text-[11px] font-mono-retro">
              {hasBudgets ? "EDIT BUDGETS" : "SET BUDGETS"}
            </button>
          </div>
          {!hasBudgets ? (
            <p className="text-xs opacity-70">Set a monthly or category spending limit to track your pace.</p>
          ) : (
            <div className="space-y-3">
              {budgetSummary.overall && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono-retro font-bold">Monthly Limit</span>
                    <span className="font-mono-retro tabular-nums">
                      ৳{budgetSummary.overall.spent.toLocaleString("en-US", { minimumFractionDigits: 2 })} / ৳{budgetSummary.overall.limit.toLocaleString("en-US", { minimumFractionDigits: 2 })} ({budgetSummary.overall.percent}%)
                    </span>
                  </div>
                  <div className="h-2 bg-current/10 rounded-full overflow-hidden" role="progressbar" aria-label="Monthly budget progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, budgetSummary.overall.percent)}>
                    <div className={`h-full rounded-full ${budgetSummary.overall.level === "over" ? "bg-red-600" : budgetSummary.overall.level === "warning" ? "bg-amber-500" : "bg-teal-600"}`} style={{ width: `${Math.min(100, budgetSummary.overall.percent)}%` }} />
                  </div>
                  <p className={`text-[11px] font-mono-retro ${budgetSummary.overall.level === "over" ? "text-red-700 dark:text-red-300 font-bold" : "opacity-75"}`}>
                    {budgetSummary.overall.remaining < 0
                      ? `Over budget by ৳${Math.abs(budgetSummary.overall.remaining).toLocaleString("en-US", { minimumFractionDigits: 2 })}`
                      : `৳${budgetSummary.overall.remaining.toLocaleString("en-US", { minimumFractionDigits: 2 })} remaining`}
                  </p>
                </div>
              )}
              {budgetSummary.perCategory.length > 0 && (
                <ul className="space-y-2 border-t border-current/15 pt-2.5">
                  {budgetSummary.perCategory.map((cat) => (
                    <li key={cat.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate flex items-center gap-1.5"><CategoryIcon icon={cat.icon} className="w-4 h-4" />{cat.name}</span>
                        <span className="font-mono-retro tabular-nums shrink-0">
                          ৳{cat.spent.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} / ৳{cat.limit.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ({cat.percent}%)
                        </span>
                      </div>
                      <div className="h-1.5 bg-current/10 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${cat.level === "over" ? "bg-red-600" : cat.level === "warning" ? "bg-amber-500" : "bg-orange-600"}`} style={{ width: `${Math.min(100, cat.percent)}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* Expenses Header & Add trigger */}
        <div className="flex items-center justify-between border-b-2 border-[#1C1917] dark:border-[#3F3F46] pb-2 pt-2">
          <h2 className="font-mono-retro font-bold text-sm flex items-center gap-2">
            <span className="bg-[#FEF08A] dark:bg-[#854D0E] text-[#1C1917] dark:text-[#FBF7EE] px-2 py-0.5 border border-[#1C1917] dark:border-[#3F3F46]">
              TRANSACTIONS
            </span>
            <span className="text-xs opacity-70 font-normal">
              ({hasActiveFilters ? `${filteredExpenses.length}/${expenses.length}` : expenses.length})
            </span>
          </h2>

          <div className="flex items-center gap-2">
            <div role="group" aria-label="Daily entry view" className="flex">
              <button aria-label="List view" aria-pressed={entryView === "list"} onClick={() => changeEntryView("list")} className={`retro-btn-secondary p-2 ${entryView === "list" ? "bg-[#FEF08A] dark:bg-[#854D0E]" : ""}`}><List className="w-4 h-4" /></button>
              <button aria-label="Grid view" aria-pressed={entryView === "grid"} onClick={() => changeEntryView("grid")} className={`retro-btn-secondary p-2 ${entryView === "grid" ? "bg-[#FEF08A] dark:bg-[#854D0E]" : ""}`}><LayoutGrid className="w-4 h-4" /></button>
            </div>
          <button
            onClick={handleOpenAddExpense}
            className="retro-btn text-xs px-3 py-1.5 font-mono-retro rounded-none flex items-center gap-1 min-h-[36px]"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>EXPENSE</span>
          </button>
          </div>
        </div>

        {/* Search & Filters */}
        {expenses.length > 0 && (
          <section aria-label="Filter transactions" className="retro-box p-3 space-y-2.5">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 absolute left-3 opacity-60 pointer-events-none" />
              <input
                type="search"
                aria-label="Search transactions"
                placeholder="Search note or category..."
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setVisibleCount(60); }}
                className="retro-input w-full !pl-9 !pr-8 py-1.5 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => { setSearchQuery(""); setVisibleCount(60); }}
                  className="absolute right-2 p-1 opacity-70 hover:opacity-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select
                aria-label="Filter by type"
                value={typeFilter}
                onChange={(e) => { setTypeFilter(e.target.value as "all" | "expense" | "income"); setVisibleCount(60); }}
                className="retro-input py-1.5 px-2 text-[11px] font-mono-retro min-w-0"
              >
                <option value="all">All types</option>
                <option value="expense">Expenses</option>
                <option value="income">Income</option>
              </select>
              <select
                aria-label="Filter by wallet"
                value={sourceFilter}
                onChange={(e) => { setSourceFilter(e.target.value as "all" | "cash" | "bank" | "mfs"); setVisibleCount(60); }}
                className="retro-input py-1.5 px-2 text-[11px] font-mono-retro min-w-0"
              >
                <option value="all">All wallets</option>
                <option value="cash">Cash</option>
                <option value="bank">Bank / Card</option>
                <option value="mfs">MFS</option>
              </select>
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => { setCategoryFilter(e.target.value); setVisibleCount(60); }}
                className="retro-input py-1.5 px-2 text-[11px] font-mono-retro min-w-0"
              >
                <option value="all">All categories</option>
                {filterCategories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            {hasActiveFilters && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="retro-btn-secondary px-3 py-1 text-[11px] font-mono-retro"
                >
                  Clear filters
                </button>
              </div>
            )}
          </section>
        )}

        {/* Expense List Grouped by Date */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="retro-box p-4 animate-pulse flex justify-between items-center"
              >
                <div className="h-4 bg-stone-300 dark:bg-stone-700 w-1/3 rounded-none"></div>
                <div className="h-6 bg-stone-300 dark:bg-stone-700 w-1/4 rounded-none"></div>
              </div>
            ))}
          </div>
        ) : groupedExpenses.length === 0 ? (
          hasActiveFilters ? (
            <div className="retro-box p-8 text-center space-y-3">
              <h3 className="font-mono-retro font-bold text-sm">
                NO MATCHING TRANSACTIONS
              </h3>
              <p className="font-mono-retro text-xs opacity-75 max-w-xs mx-auto">
                Try clearing or adjusting your search and filters.
              </p>
              <button
                type="button"
                onClick={clearFilters}
                className="retro-btn-secondary text-xs px-4 py-2 font-mono-retro mt-2 inline-flex items-center gap-1.5"
              >
                CLEAR FILTERS
              </button>
            </div>
          ) : (
            <div className="retro-box p-8 text-center space-y-3">
              <div className="text-4xl">💸</div>
              <h3 className="font-mono-retro font-bold text-sm">
                NO TRANSACTIONS RECORDED YET
              </h3>
              <p className="font-mono-retro text-xs opacity-75 max-w-xs mx-auto">
                Tap the button below or top bar to add your first expense for {formatMonthTitle(selectedMonth)}.
              </p>
              <button
                onClick={handleOpenAddExpense}
                className="retro-btn text-xs px-4 py-2 font-mono-retro mt-2 inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> ADD FIRST EXPENSE
              </button>
            </div>
          )
        ) : (
          <div className="space-y-6">
            {groupedExpenses.map((group) => (
              <div key={group.date} className="space-y-2">
                {/* Date Header with Day Total */}
                <div className="flex items-center justify-between px-1 font-mono-retro text-xs font-bold">
                  <span className="bg-[#1C1917] dark:bg-[#27272A] text-white dark:text-[#FEF08A] px-2 py-0.5 border border-[#1C1917] dark:border-[#3F3F46]">
                    {formatDateHeader(group.date)}
                  </span>
                  <span className="opacity-80">
                    Spent: ৳{group.dayTotal.toFixed(2)}
                  </span>
                </div>

                {/* Items in this date group */}
                <div data-entry-view={entryView} className={entryView === "grid" ? "grid grid-cols-2 gap-2.5" : "space-y-2.5"}>
                  <AnimatePresence>
                    {group.items.map((item) => {
                      const categoryObj =
                        typeof item.categoryId === "object"
                          ? item.categoryId
                          : null;
                      const incoming = isIncomeCategory(item.categoryId);
                      const transfer = transferDetails(item.note);
                      const saving = savingDetails(item);
                      const historicalSaving = saving?.funded === false;
                      const catName = transfer ? `${walletLabel(transfer.from, false, transfer.fromMfs)} → ${walletLabel(transfer.to, false, transfer.toMfs)}` : incomeLabel(categoryObj?.name || "Expense");
                      const catIcon = transfer ? "⇄" : categoryObj?.icon || "🏷️";

                      return (
                        <motion.div
                          key={item._id}
                          initial={false}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, x: -20 }}
                          className={`expense-row retro-box p-3 flex gap-3 hover:bg-[#FEF08A]/30 dark:hover:bg-[#3F3F46]/40 transition-colors ${entryView === "grid" ? "flex-col min-w-0" : "items-center justify-between"}`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {/* Icon badge */}
                            <div className="w-10 h-10 flex-shrink-0 flex items-center justify-center text-xl bg-[#FBF7EE] dark:bg-[#141416] border-2 border-[#1C1917] dark:border-[#3F3F46] shadow-[2px_2px_0px_0px_#1C1917] dark:shadow-[2px_2px_0px_0px_#000000]">
                              <CategoryIcon icon={catIcon} className="w-7 h-7" />
                            </div>

                            {/* Info */}
                            <div className="min-w-0">
                              <h4 className="font-mono-retro text-xs font-bold truncate">
                                {incoming && <span className="text-green-700 dark:text-green-300 mr-1">INCOME</span>}
                                {transfer && <span className="text-orange-700 dark:text-orange-300 mr-1">TRANSFER</span>}
                                {catName}
                              </h4>
                              <p className="text-[10px] opacity-60 mt-1">{transfer ? "Wallet transfer" : historicalSaving ? "Existing savings" : walletLabel(paymentSource(item), false, moneyDetails(item.note)?.mfsProvider)}</p>
                              {(transfer ? transfer.note : transactionNote(item)) && (
                                <p className="font-sans text-xs opacity-75 truncate mt-0.5">
                                  {transfer ? transfer.note : transactionNote(item)}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Right: Amount & Actions */}
                          <div className={`flex gap-2 ${entryView === "grid" ? "flex-wrap items-center justify-between" : "items-center flex-shrink-0"}`}>
                            <div className="font-mono-retro font-bold text-sm text-right">
                              {transfer || historicalSaving ? "" : incoming ? "+" : "-"}৳{item.amount.toFixed(2)}
                            </div>

                            {/* Action icons */}
                            <div className="flex items-center gap-1">
                              {loanDetails(item) ? <Link href="/loans" className="retro-btn-secondary px-2 text-[10px] font-mono-retro">LOAN</Link> : savingDetails(item) ? <Link href="/savings" className="retro-btn-secondary px-2 text-[10px] font-mono-retro">SAVING</Link> : <>
                              {!transfer && <button
                                onClick={() => handleOpenDuplicateExpense(item)}
                                className="retro-btn-secondary w-8 h-8 p-0 flex items-center justify-center min-h-[32px] min-w-[32px]"
                                title="Duplicate for today"
                                aria-label={incoming ? "Duplicate Income" : "Duplicate Expense"}
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>}
                              <button
                                onClick={() => { if (transfer) { setEditingTransfer(item); setIsTransferModalOpen(true); } else { handleOpenEditExpense(item); } }}
                                data-focus-key={`edit-expense-${item._id}`}
                                className="retro-btn-secondary w-8 h-8 p-0 flex items-center justify-center min-h-[32px] min-w-[32px]"
                                title={transfer ? "Edit Transfer" : "Edit Expense"}
                                aria-label={transfer ? "Edit Transfer" : incoming ? "Edit Income" : "Edit Expense"}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => setDeletingExpenseId(item._id)}
                                data-focus-key={`delete-expense-${item._id}`}
                                className="retro-btn-danger w-8 h-8 p-0 flex items-center justify-center min-h-[32px] min-w-[32px]"
                                title="Delete Expense"
                                aria-label={incoming ? "Delete Income" : "Delete Expense"}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button></>}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>
                </div>
              </div>
            ))}
          </div>
        )}
        {!loading && visibleCount < filteredExpenses.length && <button className="retro-btn-secondary w-full font-mono-retro text-xs" onClick={() => setVisibleCount(n => n + 60)}>SHOW MORE ({filteredExpenses.length - visibleCount} REMAINING)</button>}
      </main>

      {/* Mobile Bottom Navigation */}
      <BottomNav onOpenAddExpense={handleOpenAddExpense} />

      {/* Expense Modal (Add/Edit) */}
      <ExpenseModal
        isOpen={isExpenseModalOpen}
        onClose={() => { setIsExpenseModalOpen(false); setDuplicatingExpense(null); }}
        onSuccess={fetchExpenses}
        income={incomeMode}
        categories={incomeMode ? incomeCategories : categories}
        editingExpense={editingExpense}
        duplicateExpense={duplicatingExpense}
      />

      <TransferModal
        isOpen={isTransferModalOpen}
        onClose={() => { setIsTransferModalOpen(false); setEditingTransfer(null); }}
        onSuccess={fetchExpenses}
        editingTransfer={editingTransfer}
      />

      {user && (
        <BudgetModal
          isOpen={isBudgetModalOpen}
          onClose={() => setIsBudgetModalOpen(false)}
          userId={user.id}
          categories={categories}
          initialConfig={budgetConfig}
          onSaved={setBudgetConfig}
        />
      )}

      {isBalanceModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs px-4 py-6"
          onClick={() => setIsBalanceModalOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Balance breakdown"
            className="retro-box-lg p-5 w-full max-w-md max-h-[90dvh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b-2 border-current/20 pb-3">
              <h2 className="font-mono-retro font-bold text-sm">BALANCE BREAKDOWN</h2>
              <button type="button" aria-label="Close breakdown" onClick={() => setIsBalanceModalOpen(false)} className="retro-btn-secondary p-2">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div className="retro-box p-3 min-w-0">
                <p className="font-mono-retro text-[10px] font-bold opacity-70 uppercase">BANK / CARD</p>
                <p data-testid="bank-balance" className="font-mono-retro font-bold text-sm sm:text-base tabular-nums break-all mt-1">
                  ৳ {balance.bank.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
              <div className="retro-box p-3 min-w-0">
                <p className="font-mono-retro text-[10px] font-bold opacity-70 uppercase">CASH</p>
                <p data-testid="modal-cash-balance" className="font-mono-retro font-bold text-sm sm:text-base tabular-nums break-all mt-1">
                  ৳ {balance.cash.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
              {MFS_PROVIDERS.map((provider) => {
                const val = balance.mfsProviders[provider] ?? 0;
                if (val === 0 && !["bKash", "Nagad", "Rocket"].includes(provider)) return null;
                return (
                  <div key={provider} className="retro-box p-3 min-w-0">
                    <p className="font-mono-retro text-[10px] font-bold opacity-70 uppercase">{provider}</p>
                    <p className="font-mono-retro font-bold text-sm sm:text-base tabular-nums break-all mt-1">
                      ৳ {val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                  </div>
                );
              })}
            </div>
            <div className="border-t-2 border-current/20 pt-3 flex items-center justify-between gap-2 text-xs">
              <span className="font-mono-retro opacity-75">MFS Total: <strong data-testid="mfs-balance" className="tabular-nums">৳ {balance.mfs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
              <span className="font-mono-retro font-black tabular-nums">Total: ৳ {balance.available.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
            <button type="button" onClick={() => setIsBalanceModalOpen(false)} className="retro-btn w-full font-mono-retro text-xs">
              CLOSE
            </button>
          </section>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={!!deletingExpenseId}
        title="DELETE ENTRY"
        message="Are you sure you want to delete this entry? This action cannot be undone."
        onClose={() => setDeletingExpenseId(null)}
        onConfirm={handleDeleteExpense}
        loading={deleteLoading}
      />
    </div>
  );
}
