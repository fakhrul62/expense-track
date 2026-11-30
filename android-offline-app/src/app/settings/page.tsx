"use client";

import { getCategories, deleteCategory, errorMessage } from "@/lib/local-store";
import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import Navbar from "@/components/Navbar";
import BottomNav from "@/components/BottomNav";
import CategoryModal from "@/components/CategoryModal";
import CategoryIcon from "@/components/CategoryIcon";
import DeleteConfirmModal from "@/components/DeleteConfirmModal";
import ExpenseModal, { CategoryType } from "@/components/ExpenseModal";
import { Plus, Trash2, Edit2, ShieldCheck, ArrowLeft, Sun, Moon } from "lucide-react";
import Link from "next/link";
import DailyReminder from "@/components/DailyReminder";
import SyncStatus from "@/components/SyncStatus";
import AppUpdates from "@/components/AppUpdates";
import FontSettings from "@/components/FontSettings";

const SETTINGS_TABS = [["updates", "Updates"], ["appearance", "Appearance"], ["reminders", "Reminders"], ["account", "Account"], ["categories", "Categories"]] as const;
type SettingsTab = typeof SETTINGS_TABS[number][0];

export default function SettingsPage() {
  const { user, logout, loading: authLoading } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [tab, setTab] = useState<SettingsTab>("updates");
  function tabKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? SETTINGS_TABS.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    setTab(SETTINGS_TABS[next][0]);
    document.getElementById(`settings-tab-${SETTINGS_TABS[next][0]}`)?.focus();
  }
  const [categories, setCategories] = useState<CategoryType[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState<boolean>(false);
  const [editingCategory, setEditingCategory] = useState<CategoryType | null>(null);
  const [deletingCatId, setDeletingCatId] = useState<string | null>(null);
  const [deletingCatName, setDeletingCatName] = useState<string>("");
  const [deleteLoading, setDeleteLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);

  const fetchCategories = async () => {
    try {
      setLoading(true);
      setCategories(await getCategories());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const refresh = () => { void getCategories().then(setCategories).catch(err => setError(errorMessage(err))); };
    window.addEventListener("exptrack:cloud-change", refresh);
    return () => window.removeEventListener("exptrack:cloud-change", refresh);
  }, []);

  useEffect(() => {
    if (user) {
      void getCategories().then(setCategories).catch(err => setError(errorMessage(err))).finally(() => setLoading(false));
    }
  }, [user]);

  const handleDeleteCategory = async () => {
    if (!deletingCatId) return;
    setDeleteLoading(true);
    setError("");

    try {
      await deleteCategory(deletingCatId);

      setCategories((prev) => prev.filter((c) => c._id !== deletingCatId));
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Error deleting category");
      }
    } finally {
      setDeleteLoading(false);
      setDeletingCatId(null);
    }
  };

  const confirmDeleteCategory = (cat: CategoryType) => {
    if (cat.isDefault) return;
    setDeletingCatId(cat._id);
    setDeletingCatName(cat.name);
  };

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="retro-box p-6 font-mono-retro text-sm font-bold animate-pulse">
          LOADING SETTINGS...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col pb-36 md:pb-12 transition-colors duration-250">
      <Navbar onOpenAddExpense={() => setIsExpenseModalOpen(true)} />

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 pt-4 pb-12 space-y-6">
        {/* Navigation back */}
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="retro-btn-secondary px-3 py-1.5 font-mono-retro text-xs gap-1.5 min-h-[36px]"
          >
            <ArrowLeft className="w-4 h-4" /> BACK TO EXPENSES
          </Link>

          <span className="font-mono-retro font-bold text-xs bg-[#FEF08A] dark:bg-[#854D0E] text-[#1C1917] dark:text-[#FBF7EE] px-2 py-1 border border-[#1C1917] dark:border-[#3F3F46]">
            SETTINGS & CONFIG
          </span>
        </div>

        {error && (
          <div className="bg-[#FEE2E2] dark:bg-[#450A0A] border-2 border-[#1C1917] dark:border-[#3F3F46] p-3 font-mono-retro text-xs text-[#991B1B] dark:text-[#FCA5A5]">
            ⚠️ {error}
          </div>
        )}

        <div role="tablist" aria-label="Settings sections" className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1">{SETTINGS_TABS.map(([id,label],index) => <button key={id} id={`settings-tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls={`settings-panel-${id}`} tabIndex={tab === id ? 0 : -1} onKeyDown={event => tabKey(event,index)} onClick={() => setTab(id)} className={`${tab === id ? "retro-btn" : "retro-btn-secondary"} shrink-0 px-3 text-xs min-h-[42px]`}>{label}</button>)}</div>
        <section id="settings-panel-updates" role="tabpanel" aria-labelledby="settings-tab-updates" hidden={tab !== "updates"} tabIndex={0} className="space-y-5 focus:outline-none">
          <AppUpdates />
        </section>
        <section id="settings-panel-appearance" role="tabpanel" aria-labelledby="settings-tab-appearance" hidden={tab !== "appearance"} tabIndex={0} className="space-y-5 focus:outline-none">
        {/* Theme Settings Section */}
        <section className="retro-box-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b-2 border-[#1C1917] dark:border-[#3F3F46] pb-3">
            <div>
              <h2 className="font-mono-retro font-bold text-sm uppercase">
                App Theme
              </h2>
              <p className="font-mono-retro text-[11px] opacity-75 mt-0.5">
                Toggle between Light Cream &amp; Dark Retro mode
              </p>
            </div>
            <span className="bg-[#FEF08A] dark:bg-[#F97316] text-[#1C1917] dark:text-white border border-[#1C1917] text-[10px] font-mono-retro font-bold px-2 py-0.5 uppercase">
              {theme} MODE
            </span>
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => theme !== "light" && toggleTheme()}
              className={`flex-1 py-3 px-4 font-mono-retro text-xs font-bold border-2 flex items-center justify-center gap-2 transition-all duration-150 ${
                theme === "light"
                  ? "bg-[#FEF08A] text-[#1C1917] border-[#1C1917] shadow-[3px_3px_0px_0px_#1C1917]"
                  : "bg-[#27272A] text-stone-400 border-[#3F3F46] hover:bg-[#3F3F46]"
              }`}
            >
              <Sun className="w-4 h-4" /> LIGHT MODE
            </button>
            <button
              onClick={() => theme !== "dark" && toggleTheme()}
              className={`flex-1 py-3 px-4 font-mono-retro text-xs font-bold border-2 flex items-center justify-center gap-2 transition-all duration-150 ${
                theme === "dark"
                  ? "bg-[#F97316] text-white border-[#3F3F46] shadow-[3px_3px_0px_0px_#000000]"
                  : "bg-[#FFFDF9] text-stone-600 border-[#1C1917] hover:bg-[#FEF08A]"
              }`}
            >
              <Moon className="w-4 h-4" /> DARK MODE
            </button>
          </div>
        </section>

          <FontSettings />
        </section>
        <section id="settings-panel-reminders" role="tabpanel" aria-labelledby="settings-tab-reminders" hidden={tab !== "reminders"} tabIndex={0} className="space-y-5 focus:outline-none">
          <DailyReminder />
        </section>
        <section id="settings-panel-account" role="tabpanel" aria-labelledby="settings-tab-account" hidden={tab !== "account"} tabIndex={0} className="space-y-5 focus:outline-none">
        <section className="retro-box-lg p-5 space-y-3">
          <h2 className="font-mono-retro font-bold text-sm">YOUR ACCOUNT</h2>
          <p className="text-sm break-all">{user?.name}<br />{user?.email}</p>
          <button className="retro-btn-secondary px-4 text-sm" onClick={() => void logout().catch(e => setError(errorMessage(e)))}>SIGN OUT</button>
          <h2 className="font-mono-retro font-bold text-sm">ON THIS DEVICE</h2>
          <p className="text-sm">Tracking works offline after sign-in. Sign-in and registration need internet. Keep pending changes on this device until they sync.</p>
          <p className="text-xs opacity-75">Uninstalling the app or clearing its data removes entries that have not synced yet. Synced entries return when you sign in with the same account.</p>
        </section>

        <section className="retro-box-lg p-5 space-y-3"><h2 className="font-mono-retro font-bold text-sm">CLOUD SYNC</h2><SyncStatus detailed /></section>

          <Link href="/reports" className="retro-btn-secondary w-full px-4 font-mono-retro text-sm">VIEW REPORTS &amp; CHART</Link>
        </section>
        <section id="settings-panel-categories" role="tabpanel" aria-labelledby="settings-tab-categories" hidden={tab !== "categories"} tabIndex={0} className="space-y-5 focus:outline-none">
        {/* Category Management */}
        <section className="retro-box-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b-2 border-[#1C1917] dark:border-[#3F3F46] pb-3">
            <div>
              <h2 className="font-mono-retro font-bold text-sm uppercase">
                Expense Categories
              </h2>
              <p className="font-mono-retro text-[11px] opacity-75 mt-0.5">
                Manage default &amp; custom categories
              </p>
            </div>

            <button
              onClick={() => { setEditingCategory(null); setIsCategoryModalOpen(true); }}
              className="retro-btn text-xs px-3 py-1.5 font-mono-retro gap-1 min-h-[36px]"
            >
              <Plus className="w-4 h-4" /> ADD
            </button>
          </div>

          {/* List of categories */}
          {loading ? (
            <div className="p-4 text-center font-mono-retro text-xs animate-pulse">
              LOADING CATEGORIES...
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {categories.map((cat) => (
                <div
                  key={cat._id}
                  className="p-3 border-2 border-[#1C1917] dark:border-[#3F3F46] bg-[#FBF7EE] dark:bg-[#141416] shadow-[2px_2px_0px_0px_#1C1917] dark:shadow-[2px_2px_0px_0px_#000000] flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xl flex-shrink-0"><CategoryIcon icon={cat.icon} className="w-6 h-6" /></span>
                    <div className="min-w-0">
                      <span className="font-mono-retro font-bold text-xs truncate block">
                        {cat.name}
                      </span>
                      <span className="text-[10px] font-mono-retro opacity-75 uppercase">
                        {cat.isDefault ? "Default Category" : "Custom Category"}
                      </span>
                    </div>
                  </div>

                  {cat.isDefault ? (
                    <span
                      title="Default category cannot be deleted"
                      className="px-2 py-0.5 bg-[#FEF08A] dark:bg-[#854D0E] text-[#1C1917] dark:text-[#FBF7EE] border border-[#1C1917] dark:border-[#3F3F46] font-mono-retro text-[10px] font-bold flex-shrink-0 flex items-center gap-1"
                    >
                      <ShieldCheck className="w-3 h-3 text-[#EA580C] dark:text-[#F97316]" /> DEFAULT
                    </span>
                  ) : (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => { setEditingCategory(cat); setIsCategoryModalOpen(true); }}
                        className="retro-btn-secondary w-7 h-7 p-0 min-h-[28px] min-w-[28px] flex items-center justify-center"
                        title={`Edit ${cat.name}`}
                        aria-label={`Edit ${cat.name}`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => confirmDeleteCategory(cat)}
                        className="retro-btn-danger w-7 h-7 p-0 min-h-[28px] min-w-[28px] flex items-center justify-center"
                        title={`Delete ${cat.name}`}
                        aria-label={`Delete ${cat.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
        </section>
      </main>

      {/* Mobile Bottom Nav */}
      <BottomNav onOpenAddExpense={() => setIsExpenseModalOpen(true)} />

      {/* Add / Edit Custom Category Modal */}
      <CategoryModal
        isOpen={isCategoryModalOpen}
        onClose={() => { setIsCategoryModalOpen(false); setEditingCategory(null); }}
        onSuccess={fetchCategories}
        editingCategory={editingCategory}
      />

      {/* Delete Category Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={!!deletingCatId}
        title="DELETE CATEGORY"
        message={`Are you sure you want to delete category "${deletingCatName}"? Note: Categories with associated expenses cannot be deleted until those expenses are reassigned or removed.`}
        onClose={() => setDeletingCatId(null)}
        onConfirm={handleDeleteCategory}
        loading={deleteLoading}
      />

      {/* Expense Modal */}
      <ExpenseModal
        isOpen={isExpenseModalOpen}
        onClose={() => setIsExpenseModalOpen(false)}
        onSuccess={() => {}}
        categories={categories}
      />
    </div>
  );
}
