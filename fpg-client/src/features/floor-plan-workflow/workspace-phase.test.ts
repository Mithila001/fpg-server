import { describe, expect, it } from "vitest";
import { resolveWorkspacePhase } from "./workspace-phase";

const base = {
  generationActive: false,
  startingGeneration: false,
  hasVisibleResult: false,
  adverseResult: false,
  hasBuildableResult: false,
};

describe("workspace tab canvas phase", () => {
  it("keeps the final canvas when Land is selected", () => {
    expect(resolveWorkspacePhase({ ...base, activeTab: "land", hasBuildableResult: true, hasVisibleResult: true }))
      .toBe("final-plan");
  });

  it("retains the same review or generating canvas across sidebar tab changes", () => {
    for (const activeTab of ["land", "generate"] as const) {
      expect(resolveWorkspacePhase({ ...base, activeTab, hasBuildableResult: true })).toBe("buildable-review");
      expect(resolveWorkspacePhase({ ...base, activeTab, hasBuildableResult: true, generationActive: true })).toBe("generating");
    }
  });

  it("returns to editable land after a fresh reset", () => {
    expect(resolveWorkspacePhase({ ...base, activeTab: "land" })).toBe("editing-land");
  });

  it("switches immediately to generation context while a job is being created", () => {
    expect(resolveWorkspacePhase({ ...base, activeTab: "generate", hasBuildableResult: true, startingGeneration: true }))
      .toBe("generating");
  });

  it("shows the final plan in Generate mode", () => {
    expect(resolveWorkspacePhase({ ...base, activeTab: "generate", hasBuildableResult: true, hasVisibleResult: true }))
      .toBe("final-plan");
  });
});
