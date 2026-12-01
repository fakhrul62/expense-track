export const SYNC_SCHEMA_VERSION = 2;
export type SyncStore = "categories" | "expenses";
export interface CloudCategory { _id: string; name: string; icon: string; isDefault: boolean; createdAt: string; updatedAt: string }
export interface CloudExpense { _id: string; amount: number; categoryId: string; note: string; date: string; createdAt: string; updatedAt: string }
export interface SyncMutation { store: SyncStore; id: string; mutationId: string; deleted?: boolean; record?: CloudCategory | CloudExpense }
export interface SyncResponse {
  acknowledged: string[];
  categories: CloudCategory[];
  expenses: CloudExpense[];
  deleted: { store: SyncStore; id: string }[];
  aliases: { id: string; canonicalId: string }[];
  warnings: string[];
}
export const syncPriority = (mutation: SyncMutation) => mutation.store === "categories" ? mutation.deleted ? 3 : 0 : mutation.deleted ? 1 : 2;
const encoder = new TextEncoder();
export function selectSyncBatch(changes: SyncMutation[], maxBytes = 200_000, maxCount = 100): SyncMutation[] {
  const ordered = [...changes].sort((a, b) => syncPriority(a) - syncPriority(b));
  const batch: SyncMutation[] = [];
  for (const item of ordered) {
    if (batch.length >= maxCount) break;
    const candidate = [...batch, item];
    const bytes = encoder.encode(JSON.stringify({ schemaVersion: SYNC_SCHEMA_VERSION, mutations: candidate })).length;
    if (bytes > maxBytes) {
      if (batch.length === 0) {
        if (bytes > 256_000) throw new Error("A single pending change exceeds the 256 KB sync limit.");
        batch.push(item);
      }
      break;
    }
    batch.push(item);
  }
  return batch;
}
