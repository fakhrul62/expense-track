import { assertNonNegativeWallets, encodeMoney, encodeTransfer, entryMfsProvider, paymentSource, transferDetails, walletBalances, type MfsProvider, type PaymentSource, BANK_CATEGORY, TRANSFER_CATEGORY } from "@/lib/wallet";
import { INCOME_SOURCES, isIncomeCategory, isValidCategoryIcon, reservedIncomeName } from "@/lib/income";
import { encodeLoan, isPersonalSpending, loanDetails, loanSummaries, LOAN_CATEGORY, REPAYMENT_CATEGORY, LENT_CATEGORY, COLLECTION_CATEGORY, loanDirection, type LoanDirection } from "@/lib/loan-ledger";
import { encodeSaving, savingDetails, savingSummaries, SAVING_CATEGORY, type SavingFrequency } from "@/lib/savings-ledger";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { openDB, type DBSchema } from "idb";
import type { CategoryType, ExpenseItem } from "@/components/ExpenseModal";
import { syncPriority, type SyncMutation, type SyncResponse } from "@/lib/sync-types";

type Category = CategoryType & { createdAt: string; updatedAt: string };
type Expense = Omit<ExpenseItem, "categoryId" | "note"> & { categoryId: string; note: string; createdAt: string; updatedAt: string };
type Store = "categories" | "expenses";
type RecordType = Category | Expense;
interface LocalSchema extends DBSchema {
  categories: { key: string; value: Category };
  expenses: { key: string; value: Expense; indexes: { date: string; categoryId: string } };
  outbox: { key: string; value: SyncMutation & { key: string } };
  aliases: { key: string; value: { id: string; canonicalId: string } };
}
interface NativeStore {
  readSession(): Promise<{ value?: string }>;
  writeSession(options: { value?: string }): Promise<void>;
  setUser(options: { id: string }): Promise<void>;
  list(options: { store: Store; month?: string }): Promise<{ records: RecordType[] }>;
  put(options: { store: Store; record: RecordType }): Promise<void>;
  putBatch(options: { accountId: string; records: Expense[] }): Promise<void>;
  removeLoan(options: { accountId: string; id: string }): Promise<void>;
  removeSaving(options: { accountId: string; id: string }): Promise<void>;
  remove(options: { store: Store; id: string }): Promise<void>;
  syncPending(options: { accountId: string }): Promise<{ mutations: SyncMutation[] }>;
  syncApply(options: { accountId: string; response: SyncResponse }): Promise<void>;
}
export const nativeStore = registerPlugin<NativeStore>("ExpenseStore");
const native = nativeStore;
const isNative = () => Capacitor.isNativePlatform();
let browserDB: ReturnType<typeof openDB<LocalSchema>> | undefined;
let browserName = "exptrack-local";
let activeAccount = "";
export const currentStoreAccount = () => activeAccount;
const changed = () => window.dispatchEvent(new Event("exptrack:local-change"));
const changeRecord = (store: Store, id: string, record?: RecordType): SyncMutation & { key: string } => ({ key: `${store}:${id}`, store, id, mutationId: crypto.randomUUID(), ...(record ? { record } : { deleted: true }) });
export async function selectAccount(id: string) {
  if (!/^[a-f0-9]{24}$/.test(id)) throw new Error("Invalid account");
  activeAccount = id;
  if (isNative()) await native.setUser({ id });
  else {
    const owner = localStorage.getItem("exptrack-legacy-owner") ?? id;
    localStorage.setItem("exptrack-legacy-owner", owner);
    if (browserDB) (await browserDB).close();
    browserDB = undefined;
    browserName = owner === id ? "exptrack-local" : `exptrack-${id}`;
  }
  ready = undefined;
  await initializeStore();
}
function db() {
  return browserDB ??= openDB<LocalSchema>(browserName, 2, {
    upgrade(database, oldVersion, _newVersion, transaction) {
      if (oldVersion === 0) {
      database.createObjectStore("categories", { keyPath: "_id" });
      const expenses = database.createObjectStore("expenses", { keyPath: "_id" });
      expenses.createIndex("date", "date");
      expenses.createIndex("categoryId", "categoryId");
      }
      if (oldVersion < 2) {
        const outbox = database.createObjectStore("outbox", { keyPath: "key" });
        database.createObjectStore("aliases", { keyPath: "id" });
        if (oldVersion > 0) for (const store of ["categories", "expenses"] as const) {
          void transaction.objectStore(store).getAll().then(records => {
            for (const record of records) void outbox.put(changeRecord(store, record._id, record));
          });
        }
      }
    },
  });
}
async function list(store: Store, month?: string): Promise<RecordType[]> {
  if (isNative()) return (await native.list({ store, month })).records;
  const database = await db();
  if (store === "expenses" && month) return database.getAllFromIndex("expenses", "date", IDBKeyRange.bound(`${month}-01`, `${month}-31`));
  return database.getAll(store);
}
async function put(store: Store, record: RecordType) {
  if (isNative()) { await native.put({ store, record }); changed(); return; }
  const database = await db();
  if (store === "categories") {
    const tx = database.transaction(["categories", "outbox"], "readwrite");
    await tx.objectStore("categories").put(record as Category);
    await tx.objectStore("outbox").put(changeRecord(store, record._id, record));
    await tx.done;
  }
  else {
    const expense = record as Expense;
    const tx = database.transaction(["expenses", "categories", "outbox", "aliases"], "readwrite");
    for (let i = 0; i < 10; i++) {
      const alias = await tx.objectStore("aliases").get(expense.categoryId);
      if (!alias) break;
      expense.categoryId = alias.canonicalId;
    }
    if (!await tx.objectStore("categories").get(expense.categoryId)) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new Error("This category no longer exists. Choose another category.");
    }
    const previous = await tx.objectStore("expenses").get(expense._id);
    const saved = { ...expense, createdAt: previous?.createdAt ?? expense.createdAt };
    await tx.objectStore("expenses").put(saved);
    await tx.objectStore("outbox").put(changeRecord(store, saved._id, saved));
    await tx.done;
  }
  changed();
}
async function remove(store: Store, id: string) {
  if (isNative()) { await native.remove({ store, id }); changed(); return; }
  const database = await db();
  const tx = database.transaction(["categories", "expenses", "outbox"], "readwrite");
  if (store === "categories") {
    const category = await tx.objectStore("categories").get(id);
    const used = await tx.objectStore("expenses").index("categoryId").count(id);
    if (category?.isDefault || used) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new Error(category?.isDefault ? "Default categories cannot be deleted." : "This category has expenses. Reassign or remove them first.");
    }
  }
  await tx.objectStore(store).delete(id);
  await tx.objectStore("outbox").put(changeRecord(store, id));
  await tx.done;
  changed();
}
export async function pendingSync(accountId: string): Promise<SyncMutation[]> {
  if (activeAccount !== accountId) throw new Error("Account changed");
  const changes = isNative() ? (await native.syncPending({ accountId })).mutations : await (await db()).getAll("outbox");
  return changes.sort((a, b) => syncPriority(a) - syncPriority(b));
}
export async function applyCloudSync(accountId: string, response: SyncResponse) {
  if (activeAccount !== accountId) throw new Error("Account changed");
  if (isNative()) { await native.syncApply({ accountId, response }); return; }
  const database = await db();
  if (activeAccount !== accountId) throw new Error("Account changed");
  const tx = database.transaction(["categories", "expenses", "outbox", "aliases"], "readwrite");
  try {
    const outbox = tx.objectStore("outbox");
    const acknowledged = new Set(response.acknowledged);
    for (const pending of await outbox.getAll()) if (acknowledged.has(pending.mutationId)) await outbox.delete(pending.key);
    async function alias(oldId: string, newId: string) {
      if (oldId === newId) return;
      await tx.objectStore("aliases").put({ id: oldId, canonicalId: newId });
      const old = await tx.objectStore("categories").get(oldId);
      if (old && !await tx.objectStore("categories").get(newId)) await tx.objectStore("categories").put({ ...old, _id: newId });
      for (const expense of await tx.objectStore("expenses").index("categoryId").getAll(oldId)) await tx.objectStore("expenses").put({ ...expense, categoryId: newId });
      await tx.objectStore("categories").delete(oldId);
      for (const pending of await outbox.getAll()) {
        if (pending.store === "categories" && pending.id === oldId) {
          await outbox.delete(pending.key);
          await outbox.put({ ...pending, id: newId, key: `categories:${newId}`, ...(pending.record ? { record: { ...pending.record, _id: newId } } : {}) });
        } else if (pending.store === "expenses" && pending.record && "categoryId" in pending.record && pending.record.categoryId === oldId) {
          await outbox.put({ ...pending, record: { ...pending.record, categoryId: newId } });
        }
      }
    }
    for (const mapping of response.aliases) await alias(mapping.id, mapping.canonicalId);
    for (const category of response.categories) {
      const duplicate = (await tx.objectStore("categories").getAll()).find(item => item.name.toLowerCase() === category.name.toLowerCase() && item._id !== category._id);
      if (duplicate) await alias(duplicate._id, category._id);
      if (!await outbox.get(`categories:${category._id}`)) await tx.objectStore("categories").put(category);
    }
    for (const expense of response.expenses) {
      if (!await outbox.get(`expenses:${expense._id}`)) await tx.objectStore("expenses").put(expense);
    }
    for (const store of ["expenses", "categories"] as const) for (const item of response.deleted.filter(value => value.store === store)) {
      if (await outbox.get(`${store}:${item.id}`)) continue;
      if (store === "categories" && (item.id.startsWith("default-") || await tx.objectStore("expenses").index("categoryId").count(item.id))) continue;
      await tx.objectStore(store).delete(item.id);
    }
    await tx.done;
  } catch (error) { tx.abort(); await tx.done.catch(() => undefined); throw error; }
}
export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Could not save on this device. Please try again.";
}
let ready: Promise<void> | undefined;
export function initializeStore(): Promise<void> {
  return ready ??= (async () => {
    const existing = await list("categories") as Category[];
    const now = new Date().toISOString();
    const defaults = [
      { _id: "default-bus", name: "Bus", icon: "🚌" },
      { _id: "default-rickshaw", name: "Rickshaw", icon: "🛺" },
      { _id: "default-metro", name: "Metro", icon: "🚇" },
      { _id: "default-food", name: "Food", icon: "🍱" },
    ];
    for (const category of defaults) {
      if (!existing.some(c => c._id === category._id)) await put("categories", { ...category, isDefault: true, createdAt: now, updatedAt: now });
    }
    for (const [id, name, icon] of INCOME_SOURCES) {
      if (!existing.some(c => c._id === id)) await put('categories', { _id: id, name: 'Income: ' + name, icon, isDefault: false, createdAt: now, updatedAt: now });
    }
    if (!isNative()) void navigator.storage?.persist?.().catch(() => false);
  })().catch(error => { ready = undefined; throw error; });
}
async function allCategories(): Promise<Category[]> {
  await initializeStore();
  return (await list("categories") as Category[]).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name));
}
export async function getTransactions(month?: string, includeExistingDebt = false): Promise<ExpenseItem[]> {
  await initializeStore();
  const [expenses, categories] = await Promise.all([list("expenses", month) as Promise<Expense[]>, allCategories()]);
  const byId = new Map(categories.map(c => [c._id, c]));
  return expenses.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map(e => ({ ...e, categoryId: byId.get(e.categoryId) ?? e.categoryId }))
    .filter(e => includeExistingDebt || loanDetails(e)?.received !== false);
}
export type ExpenseInput = { amount: number; categoryId: string; note: string; date: string; source?: PaymentSource; mfsProvider?: MfsProvider };
function validateExpenseInput(input: ExpenseInput) {
  const cents = Math.round(input.amount * 100);
  if (!Number.isFinite(input.amount) || cents < 1 || cents > 99999999999 || Math.abs(input.amount * 100 - cents) > 0.0001) throw new Error("Enter an amount from 0.01 to 999,999,999.99 with at most two decimal places.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || localDate(new Date(`${input.date}T12:00:00`)) !== input.date) throw new Error("Choose a valid date.");
  if (input.note.length > 500) throw new Error("Keep the note within 500 characters.");
  if (input.source !== undefined && input.source !== "cash" && input.source !== "bank" && input.source !== "mfs") throw new Error("Choose Cash, Bank / Card, or MFS.");
  return cents;
}
function buildLedgerItem(input: ExpenseInput, id = "preview"): ExpenseItem {
  const cents = validateExpenseInput(input);
  const preserveNote = input.note.startsWith("EXTRACK-LOAN:1:") || input.note.startsWith("EXTRACK-TRANSFER:1:") || input.note.startsWith("EXTRACK-SAVING:1:");
  const resolvedSource = input.source ?? (input.categoryId === BANK_CATEGORY ? "bank" : "cash");
  return {
    _id: id,
    amount: cents / 100,
    categoryId: input.categoryId,
    date: input.date,
    note: preserveNote ? input.note.trim() : encodeMoney(input.note, resolvedSource, resolvedSource === "mfs" ? input.mfsProvider : undefined),
  };
}
async function assertLedgerWalletSafety(replacements: ExpenseItem[], removedIds: string[] = [], existingEntries?: ExpenseItem[]) {
  const before = existingEntries ?? await getTransactions(undefined, true);
  const drop = new Set([...removedIds, ...replacements.map(r => r._id)]);
  const after = [...before.filter(e => !drop.has(e._id)), ...replacements];
  assertNonNegativeWallets(before, after, localDate());
}
async function saveLedgerEntry(input: ExpenseInput, id?: string, skipBalanceCheck = false) {
  await initializeStore();
  const entryId = id ?? crypto.randomUUID();
  const built = buildLedgerItem(input, entryId);
  if (!skipBalanceCheck) await assertLedgerWalletSafety([built]);
  const now = new Date().toISOString();
  await put("expenses", { ...input, note: built.note ?? "", amount: built.amount, _id: entryId, createdAt: now, updatedAt: now });
}
export async function saveExpenses(inputs: ExpenseInput[], ids: string[]) {
  const accountId = activeAccount;
  if (!accountId) throw new Error("Sign in before saving expenses.");
  if (!inputs.length || inputs.length > 20 || ids.length !== inputs.length || new Set(ids).size !== ids.length || ids.some(id => !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))) throw new Error("Add between 1 and 20 expenses.");
  const now = new Date().toISOString();
  const records = inputs.map((input, index) => {
    const cents = validateExpenseInput(input);
    if (!input.categoryId || isIncomeCategory(input.categoryId) || input.categoryId === LOAN_CATEGORY || input.categoryId === REPAYMENT_CATEGORY || input.categoryId === LENT_CATEGORY || input.categoryId === TRANSFER_CATEGORY || input.categoryId === SAVING_CATEGORY || input.note.startsWith("EXTRACK-LOAN:1:") || input.note.startsWith("EXTRACK-TRANSFER:1:") || input.note.startsWith("EXTRACK-SAVING:1:")) throw new Error("Choose a spending category for every expense.");
    const resolvedSource = input.source ?? "cash";
    return { ...input, amount: cents / 100, note: encodeMoney(input.note, resolvedSource, resolvedSource === "mfs" ? input.mfsProvider : undefined), _id: ids[index], createdAt: now, updatedAt: now };
  });
  await initializeStore();
  await assertLedgerWalletSafety(records);
  if (accountId !== activeAccount) throw new Error("Account changed. Reopen the form and try again.");
  if (isNative()) { await native.putBatch({ accountId, records }); changed(); return; }
  const database = await db();
  if (accountId !== activeAccount) throw new Error("Account changed. Reopen the form and try again.");
  const tx = database.transaction(["expenses", "categories", "outbox", "aliases"], "readwrite");
  try {
    for (const expense of records) {
      for (let i = 0; i < 10; i++) {
        const alias = await tx.objectStore("aliases").get(expense.categoryId);
        if (!alias) break;
        expense.categoryId = alias.canonicalId;
      }
      if (!await tx.objectStore("categories").get(expense.categoryId)) throw new Error("A category no longer exists. Choose another category before saving.");
      const previous = await tx.objectStore("expenses").get(expense._id);
      const saved = { ...expense, createdAt: previous?.createdAt ?? expense.createdAt };
      await tx.objectStore("expenses").put(saved);
      await tx.objectStore("outbox").put(changeRecord("expenses", saved._id, saved));
    }
    await tx.done;
  } catch (error) { tx.abort(); await tx.done.catch(() => undefined); throw error; }
  changed();
}
export async function saveExpense(input: ExpenseInput, id?: string) {
  const previous = id ? (await getTransactions(undefined, true)).find(e => e._id === id) : undefined;
  if (id && loanDetails(previous ?? { _id: id, ...input })) throw new Error("Manage this entry on the Loans page.");
  if (id && savingDetails(previous ?? { _id: id, ...input })) throw new Error("Manage this entry on the Savings page.");
  if (id && transferDetails(previous?.note ?? input.note)) throw new Error("Edit wallet transfers using the Transfer dialog.");
  if (input.categoryId === LOAN_CATEGORY || input.categoryId === REPAYMENT_CATEGORY || input.categoryId === LENT_CATEGORY || input.categoryId === TRANSFER_CATEGORY || input.categoryId === SAVING_CATEGORY || input.note.startsWith("EXTRACK-LOAN:1:") || input.note.startsWith("EXTRACK-TRANSFER:1:") || input.note.startsWith("EXTRACK-SAVING:1:")) throw new Error("Record loans, savings, or transfers in their own section.");
  await saveLedgerEntry({ ...input, ...(input.source === undefined && previous ? { source: paymentSource(previous), ...(paymentSource(previous) === "mfs" && entryMfsProvider(previous) ? { mfsProvider: entryMfsProvider(previous) } : {}) } : {}) }, id);
}
async function ensureLoanCategory(id: string, name: string, icon = "🏦") {
  const categories = await allCategories();
  const existing = categories.find(c => c._id === id);
  if (existing) return existing._id;
  const now = new Date().toISOString();
  await put("categories", { _id: id, name, icon, isDefault: false, createdAt: now, updatedAt: now });
  return id;
}
export async function saveTransfer(input: { amount: number; from: PaymentSource; to: PaymentSource; date: string; note: string; fromMfs?: MfsProvider; toMfs?: MfsProvider }, id?: string) {
  const categoryId = await ensureLoanCategory(TRANSFER_CATEGORY, "Wallet transfer", "⇄");
  const encoded = encodeTransfer(input.from, input.to, input.note, input.fromMfs, input.toMfs);
  await saveLedgerEntry({ amount: input.amount, categoryId, date: input.date, note: encoded }, id);
}
export async function addLoan(input: { amount: number; lender: string; note: string; date: string; received: boolean; direction?: LoanDirection; source?: PaymentSource; mfsProvider?: MfsProvider }) {
  const lender = input.lender.trim();
  if (!lender || lender.length > 80) throw new Error("Enter a lender name within 80 characters.");
  if (input.note.length > 150) throw new Error("Keep the note within 150 characters.");
  if (input.date > localDate()) throw new Error("Choose today or an earlier borrowing date.");
  const direction = input.direction ?? "borrowed";
  if (direction !== "borrowed" && direction !== "lent") throw new Error("Choose I Owe or Owed to Me.");
  validateExpenseInput({ ...input, categoryId: LOAN_CATEGORY });
  const categoryId = direction === "lent" ? await ensureLoanCategory(LENT_CATEGORY, "Money lent") : LOAN_CATEGORY;
  const source = input.source ?? "cash";
  await saveLedgerEntry({ amount: input.amount, categoryId, date: input.date, note: encodeLoan({ kind: "loan", lender, note: input.note.trim(), received: input.received, direction, source, ...(source === "mfs" && input.mfsProvider ? { mfsProvider: input.mfsProvider } : {}) }) });
}
export async function updateLoan(id: string, input: { amount: number; lender: string; note: string; date: string; received: boolean; direction?: LoanDirection; source?: PaymentSource; mfsProvider?: MfsProvider }) {
  const lender = input.lender.trim();
  if (!lender || lender.length > 80) throw new Error("Enter a lender name within 80 characters.");
  if (input.note.length > 150) throw new Error("Keep the note within 150 characters.");
  const today = localDate();
  if (input.date > today) throw new Error("Choose today or an earlier borrowing date.");
  const all = await getTransactions(undefined, true);
  const existing = all.find(e => e._id === id);
  const prevDetails = existing ? loanDetails(existing) : null;
  const loan = loanSummaries(all, today).find(e => e._id === id);
  if (!existing || prevDetails?.kind !== "loan" || !loan) throw new Error("This loan no longer exists. Refresh and try again.");
  const direction = input.direction ?? loanDirection(prevDetails);
  if (direction !== "borrowed" && direction !== "lent") throw new Error("Choose I Owe or Owed to Me.");
  if ((loan.payments.length > 0 || loan.additions.length > 0) && direction !== loanDirection(prevDetails)) {
    throw new Error("Cannot change loan direction while added entries or repayments exist.");
  }
  const earliestChild = [...loan.additions, ...loan.payments].map(e => e.date).sort()[0];
  if (earliestChild && input.date > earliestChild) {
    throw new Error(`Loan date cannot be after an existing addition or repayment (${earliestChild}).`);
  }
  validateExpenseInput({ ...input, categoryId: LOAN_CATEGORY });
  const addedCents = loan.additions.filter(a => a.date <= today).reduce((s, a) => s + Math.round(a.amount * 100), 0);
  const paidCents = loan.payments.filter(p => p.date <= today).reduce((s, p) => s + Math.round(p.amount * 100), 0);
  if (Math.round(input.amount * 100) + addedCents < paidCents) {
    throw new Error("Total loan amount cannot be less than the amount already repaid.");
  }
  const categoryId = direction === "lent" ? await ensureLoanCategory(LENT_CATEGORY, "Money lent") : LOAN_CATEGORY;
  const source = input.source ?? "cash";
  const principalInput: ExpenseInput = { amount: input.amount, categoryId, date: input.date, note: encodeLoan({ kind: "loan", lender, note: input.note.trim(), received: input.received, direction, source, ...(source === "mfs" && input.mfsProvider ? { mfsProvider: input.mfsProvider } : {}) }), source };
  const childUpdates: { id: string; input: ExpenseInput }[] = [];
  if (prevDetails.lender !== lender) {
    for (const item of all) {
      const d = loanDetails(item);
      if (d && (d.kind === "addition" || d.kind === "payment") && d.loanId === id) {
        const catId = typeof item.categoryId === "string" ? item.categoryId : item.categoryId._id;
        childUpdates.push({ id: item._id, input: { amount: item.amount, categoryId: catId, date: item.date, note: encodeLoan({ ...d, lender }), source: paymentSource(item) } });
      }
    }
  }
  await assertLedgerWalletSafety([buildLedgerItem(principalInput, id), ...childUpdates.map(u => buildLedgerItem(u.input, u.id))], [], all);
  await saveLedgerEntry(principalInput, id, true);
  for (const u of childUpdates) await saveLedgerEntry(u.input, u.id, true);
}
export async function updateLoanAddition(id: string, input: { amount: number; date: string; note: string; received: boolean; source?: PaymentSource; mfsProvider?: MfsProvider }) {
  if (input.note.length > 150) throw new Error("Keep the note within 150 characters.");
  const today = localDate();
  const all = await getTransactions(undefined, true);
  const existing = all.find(e => e._id === id);
  const details = existing ? loanDetails(existing) : null;
  if (!existing || details?.kind !== "addition" || !details.loanId) throw new Error("This loan addition no longer exists. Refresh and try again.");
  const loan = loanSummaries(all, today).find(e => e._id === details.loanId);
  if (!loan) throw new Error("The parent loan no longer exists. Refresh and try again.");
  if (input.date < loan.date || input.date > today) throw new Error("Choose a date between the original loan and today.");
  validateExpenseInput({ ...input, categoryId: LOAN_CATEGORY });
  const otherAddedCents = loan.additions.filter(a => a._id !== id && a.date <= today).reduce((s, a) => s + Math.round(a.amount * 100), 0);
  const basePrincipalCents = loan.date <= today ? Math.round(loan.principalAmount * 100) : 0;
  const paidCents = loan.payments.filter(p => p.date <= today).reduce((s, p) => s + Math.round(p.amount * 100), 0);
  if (basePrincipalCents + otherAddedCents + Math.round(input.amount * 100) < paidCents) {
    throw new Error("Total loan amount cannot be less than the amount already repaid.");
  }
  const direction = loanDirection(loan.details);
  const categoryId = direction === "lent" ? await ensureLoanCategory(LENT_CATEGORY, "Money lent") : LOAN_CATEGORY;
  const source = input.source ?? "cash";
  const nextInput: ExpenseInput = { amount: input.amount, categoryId, date: input.date, note: encodeLoan({ kind: "addition", lender: loan.details.lender.slice(0, 80), loanId: loan._id, note: input.note.trim(), received: input.received, direction, source, ...(source === "mfs" && input.mfsProvider ? { mfsProvider: input.mfsProvider } : {}) }), source };
  await assertLedgerWalletSafety([buildLedgerItem(nextInput, id)], [], all);
  await saveLedgerEntry(nextInput, id, true);
}
export async function updateLoanPayment(id: string, input: { amount: number; date: string; note: string; source?: PaymentSource; mfsProvider?: MfsProvider }) {
  if (input.note.length > 150) throw new Error("Keep the note within 150 characters.");
  const today = localDate();
  const all = await getTransactions(undefined, true);
  const existing = all.find(e => e._id === id);
  const details = existing ? loanDetails(existing) : null;
  if (!existing || details?.kind !== "payment" || !details.loanId) throw new Error("This repayment no longer exists. Refresh and try again.");
  const loan = loanSummaries(all, today).find(e => e._id === details.loanId);
  if (!loan) throw new Error("The parent loan no longer exists. Refresh and try again.");
  if (input.date < loan.date || input.date > today) throw new Error("Choose a repayment date between borrowing and today.");
  validateExpenseInput({ ...input, categoryId: REPAYMENT_CATEGORY });
  const otherPaidCents = loan.payments.filter(p => p._id !== id && p.date <= today).reduce((s, p) => s + Math.round(p.amount * 100), 0);
  const maxCents = Math.max(0, Math.round(loan.amount * 100) - otherPaidCents);
  const newCents = Math.round(input.amount * 100);
  if (!Number.isFinite(input.amount) || newCents < 1 || newCents > maxCents) {
    throw new Error("Repayment must be greater than zero and no more than the remaining balance.");
  }
  const direction = loanDirection(loan.details);
  const categoryId = direction === "lent" ? COLLECTION_CATEGORY : await ensureLoanCategory(REPAYMENT_CATEGORY, "Loan repayment");
  const source = input.source ?? "cash";
  const nextInput: ExpenseInput = { amount: input.amount, categoryId, date: input.date, note: encodeLoan({ kind: "payment", lender: loan.details.lender.slice(0, 80), loanId: loan._id, note: input.note.trim(), direction, source, ...(source === "mfs" && input.mfsProvider ? { mfsProvider: input.mfsProvider } : {}) }), source };
  await assertLedgerWalletSafety([buildLedgerItem(nextInput, id)], [], all);
  await saveLedgerEntry(nextInput, id, true);
}
export async function addToLoan(id: string, input: { amount: number; date: string; note: string; received: boolean; source?: PaymentSource; mfsProvider?: MfsProvider }) {
  const loan = loanSummaries(await getTransactions(undefined, true), localDate()).find(e => e._id === id);
  if (!loan) throw new Error("This loan no longer exists. Refresh and try again.");
  if (input.note.length > 150) throw new Error("Keep the note within 150 characters.");
  if (input.date < loan.date || input.date > localDate()) throw new Error("Choose a date between the original loan and today.");
  validateExpenseInput({ ...input, categoryId: LOAN_CATEGORY });
  const direction = loanDirection(loan.details);
  const categoryId = direction === "lent" ? await ensureLoanCategory(LENT_CATEGORY, "Money lent") : LOAN_CATEGORY;
  const source = input.source ?? "cash";
  await saveLedgerEntry({ amount: input.amount, categoryId, date: input.date, note: encodeLoan({ kind: "addition", lender: loan.details.lender.slice(0, 80), loanId: id, note: input.note.trim(), received: input.received, direction, source, ...(source === "mfs" && input.mfsProvider ? { mfsProvider: input.mfsProvider } : {}) }) });
}
export async function repayLoan(id: string, amount: number, date: string, note: string, source: PaymentSource = "cash", mfsProvider?: MfsProvider) {
  const save = async () => {
    const loan = loanSummaries(await getTransactions(undefined, true), localDate()).find(e => e._id === id);
    if (!loan) throw new Error("This loan no longer exists. Refresh and try again.");
    if (!Number.isFinite(amount) || Math.round(amount * 100) < 1 || Math.round(amount * 100) > Math.round(loan.remaining * 100)) throw new Error("Repayment must be greater than zero and no more than the remaining balance.");
    if (date < loan.date || date > localDate()) throw new Error("Choose a repayment date between borrowing and today.");
    if (note.length > 150) throw new Error("Keep the note within 150 characters.");
    const direction = loanDirection(loan.details);
    const categoryId = direction === "lent" ? COLLECTION_CATEGORY : await ensureLoanCategory(REPAYMENT_CATEGORY, "Loan repayment");
    await saveLedgerEntry({ amount, date, categoryId, note: encodeLoan({ kind: "payment", lender: loan.details.lender.slice(0,80), loanId: id, note: note.trim(), direction, source, ...(source === "mfs" && mfsProvider ? { mfsProvider } : {}) }) });
  };
  if (!isNative() && navigator.locks) await navigator.locks.request(`exptrack-loan-${activeAccount}-${id}`, save);
  else await save();
}
export async function addSaving(input: { title: string; amount: number; target?: number; installment?: number; frequency?: SavingFrequency; date: string; note: string; funded: boolean; source?: PaymentSource; mfsProvider?: MfsProvider }) {
  const title = input.title.trim();
  if (!title || title.length > 80) throw new Error("Enter a savings name within 80 characters.");
  if (input.note.length > 150) throw new Error("Keep the note within 150 characters.");
  if (input.funded && input.date > localDate()) throw new Error("Choose today or an earlier date for funded savings.");
  validateExpenseInput({ ...input, categoryId: SAVING_CATEGORY });
  const categoryId = await ensureLoanCategory(SAVING_CATEGORY, "Savings deposit", "🐷");
  const source = input.source ?? "cash";
  await saveLedgerEntry({
    amount: input.amount,
    categoryId,
    date: input.date,
    note: encodeSaving({
      kind: "plan",
      title,
      note: input.note.trim(),
      funded: input.funded,
      ...(input.target && input.target > 0 ? { target: Math.round(input.target * 100) / 100 } : {}),
      ...(input.installment && input.installment > 0 ? { installment: Math.round(input.installment * 100) / 100 } : {}),
      frequency: input.frequency ?? "monthly",
      source,
      ...(source === "mfs" && input.mfsProvider ? { mfsProvider: input.mfsProvider } : {}),
    }),
  });
}
export async function updateSaving(id: string, input: { title: string; amount: number; target?: number; installment?: number; frequency?: SavingFrequency; date: string; note: string; funded: boolean; source?: PaymentSource; mfsProvider?: MfsProvider }) {
  const title = input.title.trim();
  if (!title || title.length > 80) throw new Error("Enter a savings name within 80 characters.");
  if (input.note.length > 150) throw new Error("Keep the note within 150 characters.");
  const today = localDate();
  if (input.funded && input.date > today) throw new Error("Choose today or an earlier date for funded savings.");
  const all = await getTransactions(undefined, true);
  const existing = all.find(e => e._id === id);
  const prevDetails = existing ? savingDetails(existing) : null;
  const plan = savingSummaries(all, today).find(s => s._id === id);
  if (!existing || prevDetails?.kind !== "plan" || !plan) throw new Error("This savings plan no longer exists. Refresh and try again.");
  const earliestDeposit = plan.deposits.map(d => d.date).sort()[0];
  if (earliestDeposit && input.date > earliestDeposit) {
    throw new Error(`Start date cannot be after an existing deposit (${earliestDeposit}).`);
  }
  validateExpenseInput({ ...input, categoryId: SAVING_CATEGORY });
  const categoryId = await ensureLoanCategory(SAVING_CATEGORY, "Savings deposit", "🐷");
  const source = input.source ?? "cash";
  const planInput: ExpenseInput = {
    amount: input.amount,
    categoryId,
    date: input.date,
    source,
    note: encodeSaving({
      kind: "plan",
      title,
      note: input.note.trim(),
      funded: input.funded,
      ...(input.target && input.target > 0 ? { target: Math.round(input.target * 100) / 100 } : {}),
      ...(input.installment && input.installment > 0 ? { installment: Math.round(input.installment * 100) / 100 } : {}),
      frequency: input.frequency ?? "monthly",
      source,
      ...(source === "mfs" && input.mfsProvider ? { mfsProvider: input.mfsProvider } : {}),
    }),
  };
  const depositUpdates: { id: string; input: ExpenseInput }[] = [];
  if (prevDetails.title !== title) {
    for (const item of plan.deposits) {
      const d = savingDetails(item);
      if (d?.kind === "deposit") {
        depositUpdates.push({ id: item._id, input: { amount: item.amount, categoryId, date: item.date, note: encodeSaving({ ...d, title: title.slice(0, 80) }), source: paymentSource(item) } });
      }
    }
  }
  await assertLedgerWalletSafety([buildLedgerItem(planInput, id), ...depositUpdates.map(u => buildLedgerItem(u.input, u.id))], [], all);
  await saveLedgerEntry(planInput, id, true);
  for (const u of depositUpdates) await saveLedgerEntry(u.input, u.id, true);
}
export async function updateSavingDeposit(id: string, input: { amount: number; date: string; note: string; source?: PaymentSource; mfsProvider?: MfsProvider }) {
  if (input.note.length > 150) throw new Error("Keep the note within 150 characters.");
  const today = localDate();
  const all = await getTransactions(undefined, true);
  const existing = all.find(e => e._id === id);
  const details = existing ? savingDetails(existing) : null;
  if (!existing || details?.kind !== "deposit" || !details.savingId) throw new Error("This deposit no longer exists. Refresh and try again.");
  const plan = savingSummaries(all, today).find(s => s._id === details.savingId);
  if (!plan) throw new Error("This savings plan no longer exists. Refresh and try again.");
  if (input.date < plan.date || input.date > today) throw new Error("Choose a deposit date between the start date and today.");
  validateExpenseInput({ ...input, categoryId: SAVING_CATEGORY });
  const categoryId = await ensureLoanCategory(SAVING_CATEGORY, "Savings deposit", "🐷");
  const source = input.source ?? "cash";
  const nextInput: ExpenseInput = {
    amount: input.amount,
    date: input.date,
    categoryId,
    source,
    note: encodeSaving({
      kind: "deposit",
      title: plan.details.title.slice(0, 80),
      savingId: plan._id,
      note: input.note.trim(),
      funded: true,
      source,
      ...(source === "mfs" && input.mfsProvider ? { mfsProvider: input.mfsProvider } : {}),
    }),
  };
  await assertLedgerWalletSafety([buildLedgerItem(nextInput, id)], [], all);
  await saveLedgerEntry(nextInput, id, true);
}
export async function depositSaving(id: string, amount: number, date: string, note: string, source: PaymentSource = "cash", mfsProvider?: MfsProvider) {
  const plan = savingSummaries(await getTransactions(undefined, true), localDate()).find(s => s._id === id);
  if (!plan) throw new Error("This savings plan no longer exists. Refresh and try again.");
  if (!Number.isFinite(amount) || Math.round(amount * 100) < 1) throw new Error("Deposit must be greater than zero.");
  if (date < plan.date || date > localDate()) throw new Error("Choose a deposit date between the start date and today.");
  if (note.length > 150) throw new Error("Keep the note within 150 characters.");
  const categoryId = await ensureLoanCategory(SAVING_CATEGORY, "Savings deposit", "🐷");
  await saveLedgerEntry({
    amount,
    date,
    categoryId,
    note: encodeSaving({
      kind: "deposit",
      title: plan.details.title.slice(0, 80),
      savingId: id,
      note: note.trim(),
      funded: true,
      source,
      ...(source === "mfs" && mfsProvider ? { mfsProvider } : {}),
    }),
  });
}
export async function deleteSaving(id: string) {
  const accountId = activeAccount;
  if (!accountId) throw new Error("Sign in before deleting savings.");
  const all = await getTransactions(undefined, true);
  const removedIds = all.filter(r => r._id === id || (savingDetails(r)?.kind === "deposit" && savingDetails(r)?.savingId === id)).map(r => r._id);
  await assertLedgerWalletSafety([], removedIds, all);
  if (isNative()) { await native.removeSaving({ accountId, id }); changed(); return; }
  const database = await db();
  if (accountId !== activeAccount) throw new Error("Account changed. Try again.");
  const tx = database.transaction(["expenses", "outbox"], "readwrite");
  try {
    const records = await tx.objectStore("expenses").getAll();
    const plan = records.find(record => record._id === id);
    if (!plan || savingDetails(plan)?.kind !== "plan") throw new Error("This savings plan no longer exists. Refresh and try again.");
    for (const record of records) {
      const details = savingDetails(record);
      if (record._id === id || (details?.kind === "deposit" && details.savingId === id)) {
        await tx.objectStore("expenses").delete(record._id);
        await tx.objectStore("outbox").put(changeRecord("expenses", record._id));
      }
    }
    await tx.done;
  } catch (error) { tx.abort(); await tx.done.catch(() => undefined); throw error; }
  changed();
}
export async function deleteSavingDeposit(id: string) {
  const all = await getTransactions(undefined, true);
  const entry = all.find(e => e._id === id);
  if (!entry || savingDetails(entry)?.kind !== "deposit") throw new Error("This deposit no longer exists. Refresh and try again.");
  await assertLedgerWalletSafety([], [id], all);
  return remove("expenses", id);
}
export async function deleteLoan(id: string) {
  const accountId = activeAccount;
  if (!accountId) throw new Error("Sign in before deleting a loan.");
  const all = await getTransactions(undefined, true);
  const removedIds = all.filter(r => {
    const d = loanDetails(r);
    return r._id === id || ((d?.kind === "payment" || d?.kind === "addition") && d.loanId === id);
  }).map(r => r._id);
  await assertLedgerWalletSafety([], removedIds, all);
  if (isNative()) { await native.removeLoan({ accountId, id }); changed(); return; }
  const database = await db();
  if (accountId !== activeAccount) throw new Error("Account changed. Try again.");
  const tx = database.transaction(["expenses", "outbox"], "readwrite");
  try {
    const records = await tx.objectStore("expenses").getAll();
    const loan = records.find(record => record._id === id);
    if (!loan || loanDetails(loan)?.kind !== "loan") throw new Error("This loan no longer exists. Refresh and try again.");
    for (const record of records) {
      const details = loanDetails(record);
      if (record._id === id || ((details?.kind === "payment" || details?.kind === "addition") && details.loanId === id)) {
        await tx.objectStore("expenses").delete(record._id);
        await tx.objectStore("outbox").put(changeRecord("expenses", record._id));
      }
    }
    await tx.done;
  } catch (error) { tx.abort(); await tx.done.catch(() => undefined); throw error; }
  changed();
}
function validateCategoryInput(name: string, icon: string, categories: Category[], ignoreId?: string) {
  const trimmed = name.trim();
  if (reservedIncomeName(trimmed)) throw new Error("This name is reserved for income sources.");
  if (!trimmed || trimmed.length > 40) throw new Error("Use a category name between 1 and 40 characters.");
  if (categories.some(c => c._id !== ignoreId && c.name.toLowerCase() === trimmed.toLowerCase())) throw new Error("A category with this name already exists.");
  if (!isValidCategoryIcon(icon)) throw new Error("Choose a single emoji or a smaller image icon.");
  return { name: trimmed, icon: icon || "🏷️" };
}
export async function addCategory(name: string, icon: string) {
  const categories = await getCategories();
  const valid = validateCategoryInput(name, icon, categories);
  const now = new Date().toISOString();
  await put("categories", { _id: crypto.randomUUID(), name: valid.name, icon: valid.icon, isDefault: false, createdAt: now, updatedAt: now });
}
export async function updateCategory(id: string, name: string, icon: string) {
  const categories = await getCategories();
  const existing = categories.find(c => c._id === id);
  if (!existing) throw new Error("Category not found. Refresh and try again.");
  if (existing.isDefault) throw new Error("Default categories cannot be edited.");
  const valid = validateCategoryInput(name, icon, categories, id);
  await put("categories", { ...existing, name: valid.name, icon: valid.icon, updatedAt: new Date().toISOString() });
}
export async function deleteLoanPayment(id: string) {
  const all = await getTransactions(undefined, true);
  const entry = all.find(e => e._id === id);
  if (!entry || loanDetails(entry)?.kind !== "payment") throw new Error("This repayment no longer exists. Refresh and try again.");
  await assertLedgerWalletSafety([], [id], all);
  return remove("expenses", id);
}
export async function deleteLoanAddition(id: string) {
  const today = localDate();
  const all = await getTransactions(undefined, true);
  const entry = all.find(e => e._id === id);
  const details = entry ? loanDetails(entry) : null;
  if (!entry || details?.kind !== "addition") throw new Error("This loan addition no longer exists. Refresh and try again.");
  const loan = details.loanId ? loanSummaries(all, today).find(l => l._id === details.loanId) : undefined;
  if (loan) {
    const entryCents = entry.date <= today ? Math.round(entry.amount * 100) : 0;
    if (Math.round(loan.amount * 100) - entryCents < Math.round(loan.paid * 100)) {
      throw new Error("Cannot delete this added amount because repayments already exceed the remaining loan total.");
    }
  }
  await assertLedgerWalletSafety([], [id], all);
  return remove("expenses", id);
}
export const deleteExpense = async (id: string) => {
  const all = await getTransactions(undefined, true);
  const entry = all.find(e => e._id === id);
  if (entry && loanDetails(entry)) throw new Error("Loan records are kept with their repayment history.");
  if (entry && savingDetails(entry)) throw new Error("Manage savings entries on the Savings page.");
  await assertLedgerWalletSafety([], [id], all);
  return remove("expenses", id);
};
export const deleteCategory = (id: string) => { if (isIncomeCategory(id)) throw new Error("Income sources cannot be deleted."); return remove("categories", id); };

export async function getCategories() { return (await allCategories()).filter(c => !isIncomeCategory(c._id) && c._id !== REPAYMENT_CATEGORY && c._id !== LENT_CATEGORY && c._id !== TRANSFER_CATEGORY && c._id !== SAVING_CATEGORY && !["loan repayment", "money lent", "wallet transfer", "savings deposit"].includes(c.name.toLowerCase())); }
export async function getIncomeCategories() { return (await allCategories()).filter(c => isIncomeCategory(c._id) && c._id !== LOAN_CATEGORY).sort((a,b) => INCOME_SOURCES.findIndex(([id]) => id === a._id) - INCOME_SOURCES.findIndex(([id]) => id === b._id)).map(c => ({ ...c, name: c.name.replace(/^Income: /, '') })); }
export async function getExpenses(month: string) { return (await getTransactions(month)).filter(isPersonalSpending); }
export async function getBalance() {
  return walletBalances(await getTransactions(), localDate());
}
