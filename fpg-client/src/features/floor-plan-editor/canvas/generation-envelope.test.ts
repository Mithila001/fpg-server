import { describe, expect, it } from "vitest";
import { generationEnvelope } from "./generation-envelope";

describe("local generation envelope", () => {
  it("uses width along X and length along Y without site offsets", () => {
    expect(generationEnvelope({ maxWidth: 120, maxLength: 150 })).toEqual([
      { x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 150 }, { x: 0, y: 150 },
    ]);
  });
});
