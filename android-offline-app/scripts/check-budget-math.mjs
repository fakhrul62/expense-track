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

const { computeBudgetSummary, budgetStatus } = load('src/lib/budgets.ts');
const { encodeTransfer, TRANSFER_CATEGORY } = load('src/lib/wallet.ts');
const { encodeSaving, SAVING_CATEGORY } = load('src/lib/savings-ledger.ts');

const categories = [
  { _id: 'cat-food', name: 'Food', icon: '🍱', isDefault: true },
  { _id: 'cat-bus', name: 'Bus', icon: '🚌', isDefault: true },
];
const entries = [
  { _id: '1', amount: 800, categoryId: categories[0], date: '2026-11-05', note: '' },
  { _id: '2', amount: 250, categoryId: categories[1], date: '2026-11-06', note: '' },
  // Income, transfers, and future entries must be excluded from budget spend.
  { _id: '3', amount: 5000, categoryId: { _id: '10000000-0000-4000-8000-000000000001', name: 'Salary', icon: '💼', isDefault: true }, date: '2026-11-01', note: '' },
  { _id: '4', amount: 1000, categoryId: TRANSFER_CATEGORY, date: '2026-11-06', note: encodeTransfer('bank', 'mfs', 'bKash', undefined, 'bKash') },
  { _id: '4b', amount: 5000, categoryId: SAVING_CATEGORY, date: '2026-11-06', note: encodeSaving({ kind: 'plan', title: 'Old DPS', note: '', funded: false }) },
  { _id: '5', amount: 900, categoryId: categories[0], date: '2026-11-28', note: '' },
];

const summary = computeBudgetSummary(
  entries,
  categories,
  { monthlyLimit: 1200, categoryLimits: { 'cat-food': 1000, 'cat-bus': 200 } },
  '2026-11-15',
);

assert.equal(summary.overall.spent, 1050);
assert.equal(summary.overall.remaining, 150);
assert.equal(summary.overall.percent, 88);
assert.equal(summary.overall.level, 'warning');

assert.equal(summary.perCategory[0].id, 'cat-bus');
assert.equal(summary.perCategory[0].level, 'over');
assert.equal(summary.perCategory[0].remaining, -50);
assert.equal(summary.perCategory[1].id, 'cat-food');
assert.equal(summary.perCategory[1].level, 'warning');
assert.equal(budgetStatus(0, 500).level, 'ok');

console.log('PASS: budget integer-cent progress, 80% warning, 100% over-limit, and exclusion of income, transfers, and future entries.');
