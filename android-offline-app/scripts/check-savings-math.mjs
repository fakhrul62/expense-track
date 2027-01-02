import ts from 'typescript';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const cache = new Map();
function load(path) {
  if (cache.has(path)) return cache.get(path);
  const exports = {};
  cache.set(path, exports);
  const source = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, { exports, require: (name) => load(name.replace('@/', 'src/') + '.ts') });
  return exports;
}

const { encodeSaving, savingSummaries, SAVING_CATEGORY } = load('src/lib/savings-ledger.ts');
const { walletBalances, BANK_CATEGORY } = load('src/lib/wallet.ts');
const { makeReport } = load('src/lib/reports.ts');

const entry = (id, amount, categoryId, date, note) => ({
  _id: id,
  amount,
  categoryId: { _id: categoryId, name: 'Savings deposit', icon: '🐷', isDefault: false },
  date,
  note,
});

const entries = [
  entry('bank-in', 10000, BANK_CATEGORY, '2026-11-01', ''),
  entry('plan-1', 2000, SAVING_CATEGORY, '2026-11-05', encodeSaving({
    kind: 'plan',
    title: 'BRAC DPS',
    note: 'Monthly DPS',
    funded: true,
    target: 10000,
    installment: 2000,
    frequency: 'monthly',
    source: 'bank',
  })),
  entry('dep-1', 2000, SAVING_CATEGORY, '2026-12-05', encodeSaving({
    kind: 'deposit',
    title: 'BRAC DPS',
    savingId: 'plan-1',
    note: 'Dec installment',
    funded: true,
    source: 'mfs',
    mfsProvider: 'bKash',
  })),
  // Existing historical saving should not deduct current wallets or cash flow reports.
  entry('plan-2', 5000, SAVING_CATEGORY, '2026-11-02', encodeSaving({
    kind: 'plan',
    title: 'Old Sanchaypatra',
    note: '',
    funded: false,
    frequency: 'one-time',
  })),
];

const summaries = savingSummaries(entries, '2026-12-10');
assert.equal(summaries.length, 2);
const dps = summaries.find((s) => s._id === 'plan-1');
assert.equal(dps.saved, 4000);
assert.equal(dps.remaining, 6000);
assert.equal(dps.percent, 40);
assert.equal(dps.nextDueDate, '2027-01-05');

const balances = walletBalances(entries, '2026-12-10');
assert.equal(balances.bank, 8000);
assert.equal(balances.mfs, -2000);
assert.equal(balances.mfsProviders.bKash, -2000);

const rep = makeReport(entries, '2026-11', '2026-12-10');
assert.equal(rep.income, 10000);
assert.equal(rep.expense, 0);
assert.equal(rep.loanSavingOut, 2000);
assert.equal(rep.loanSavingNet, -2000);
assert.equal(rep.closing, 8000);

console.log('PASS: savings summaries, installment due-date advance, wallet deductions, historical exclusion, and reports.');
