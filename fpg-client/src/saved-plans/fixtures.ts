import { validSavedResult, type SavedPlan } from "./storage";

export function exportSavedPlan(plan: SavedPlan) {
  if (!validSavedResult(plan)) throw new Error("This saved floor plan is incompatible.");
  const url = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "floor-plan-" + plan.id.replace(/[^a-zA-Z0-9_-]/g, "_") + ".json";
  document.body.appendChild(link);
  try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

export async function loadFixture(name: string, signal: AbortSignal) {
  if (!import.meta.env.DEV) throw new Error("Fixtures are only available in development.");
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) throw new Error("Invalid fixture name.");
  const response = await fetch(import.meta.env.BASE_URL + "dev/fixtures/floor-plans/" + name + ".json", { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Floor-plan fixture not found: " + name);
  const record: unknown = await response.json();
  if (!record || typeof record !== "object" || !("id" in record) || typeof record.id !== "string") throw new Error("Invalid floor-plan fixture.");
  const result = validSavedResult(record as SavedPlan);
  if (!result) throw new Error("Incompatible floor-plan fixture: " + name);
  return result;
}
