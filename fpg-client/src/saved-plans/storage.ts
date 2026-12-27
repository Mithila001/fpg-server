import { parseResult, type GenerationResult } from "../generation/job-types";

const databaseName = "fpg-saved-floor-plans";
const storeName = "plans";
export const savedPlanSchema = 1;

export interface SavedPlan {
  id: string;
  name: string;
  savedAt: string;
  schemaVersion: number;
  result: unknown;
}

const openDatabase = () => new Promise<IDBDatabase>((resolve, reject) => {
  if (!globalThis.indexedDB) { reject(new Error("Browser storage is unavailable.")); return; }
  const request = indexedDB.open(databaseName, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: "id" });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("Could not open saved floor plans."));
  request.onblocked = () => reject(new Error("Saved floor plan storage is blocked by another browser tab."));
});

async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const request = action(tx.objectStore(storeName));
      let value: T | undefined;
      request.onsuccess = () => { value = request.result; };
      request.onerror = () => reject(request.error ?? new Error("Saved floor plan storage failed."));
      tx.oncomplete = () => resolve(value as T);
      tx.onerror = () => reject(tx.error ?? new Error("Saved floor plan storage failed."));
      tx.onabort = () => reject(tx.error ?? new Error("Saved floor plan storage failed."));
    });
  } finally { db.close(); }
}

export async function listSavedPlans(): Promise<SavedPlan[]> {
  const records = await transact<unknown[]>("readonly", store => store.getAll());
  return records.filter((item): item is Record<string, unknown> => !!item && typeof item === "object" && typeof (item as SavedPlan).id === "string")
    .map(item => ({ id: item.id as string, name: typeof item.name === "string" ? item.name : "Saved floor plan", savedAt: typeof item.savedAt === "string" ? item.savedAt : "", schemaVersion: typeof item.schemaVersion === "number" ? item.schemaVersion : 0, result: item.result }))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function savePlan(result: GenerationResult): Promise<SavedPlan> {
  const savedAt = new Date().toISOString();
  const name = `Floor plan · ${(result.floor_plan.width / 10).toFixed(1)} × ${(result.floor_plan.length / 10).toFixed(1)} m`;
  const record: SavedPlan = { id: crypto.randomUUID(), name, savedAt, schemaVersion: savedPlanSchema, result };
  await transact("readwrite", store => store.add(record));
  return record;
}

export async function getSavedPlan(id: string): Promise<SavedPlan | null> {
  const item = await transact<unknown>("readonly", store => store.get(id));
  if (!item || typeof item !== "object" || typeof (item as Record<string, unknown>).id !== "string") return null;
  const value = item as Record<string, unknown>;
  return { id: value.id as string, name: typeof value.name === "string" ? value.name : "Saved floor plan", savedAt: typeof value.savedAt === "string" ? value.savedAt : "", schemaVersion: typeof value.schemaVersion === "number" ? value.schemaVersion : 0, result: value.result };
}

export async function deleteSavedPlan(id: string): Promise<void> {
  await transact("readwrite", store => store.delete(id));
}

export function validSavedResult(record: SavedPlan): GenerationResult | null {
  if (record.schemaVersion !== savedPlanSchema || !record.result || typeof record.result !== "object") return null;
  try {
    const jobId = (record.result as { job_id?: unknown }).job_id;
    if (typeof jobId !== "string") return null;
    return parseResult(record.result, jobId);
  } catch { return null; }
}
