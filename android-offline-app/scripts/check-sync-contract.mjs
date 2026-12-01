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
  vm.runInNewContext(source, { exports, TextEncoder, require: (name) => load(name.replace('@/', 'src/') + '.ts') });
  return exports;
}

const { selectSyncBatch, SYNC_SCHEMA_VERSION } = load('src/lib/sync-types.ts');
const { TRANSFER_CATEGORY } = load('src/lib/wallet.ts');
const { SAVING_CATEGORY } = load('src/lib/savings-ledger.ts');
const { isValidCategoryIcon } = load('src/lib/income.ts');

assert.equal(SYNC_SCHEMA_VERSION, 2);
assert.notEqual(TRANSFER_CATEGORY, '20000000-0000-4000-8000-000000000003');
assert.notEqual(SAVING_CATEGORY, '20000000-0000-4000-8000-000000000003');
assert.notEqual(TRANSFER_CATEGORY, SAVING_CATEGORY);

// 40 near-8KB image category mutations must be split under 200 KB rather than hitting 413.
const bigIcon = 'data:image/png;base64,' + 'A'.repeat(7900);
assert.equal(isValidCategoryIcon(bigIcon), true);
assert.equal(isValidCategoryIcon('data:image/svg+xml;base64,AAAA'), false);

const now = new Date().toISOString();
const mutations = Array.from({ length: 40 }, (_, i) => ({
  store: 'categories',
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  mutationId: `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  record: { _id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, name: `Cat ${i}`, icon: bigIcon, isDefault: false, createdAt: now, updatedAt: now },
}));
const batch = selectSyncBatch(mutations);
assert(batch.length < 40 && batch.length > 0, `Expected split batch, got ${batch.length}`);
const bytes = new TextEncoder().encode(JSON.stringify({ schemaVersion: SYNC_SCHEMA_VERSION, mutations: batch })).length;
assert(bytes <= 200_000, `Batch exceeded 200KB: ${bytes}`);

console.log('PASS: sync schema v2, non-colliding system UUIDs, raster-only image icon validation, and byte-bounded sync batching.');
