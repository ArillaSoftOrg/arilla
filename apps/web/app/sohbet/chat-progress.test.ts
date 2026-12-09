import { describe, expect, it } from "vitest";
import { progressLabel } from "./chat-progress.ts";

const steps = [
  { afterMs: 4000, label: "b" },
  { afterMs: 12000, label: "c" },
];

describe("progressLabel", () => {
  it("uses the default label until the first step", () => {
    expect(progressLabel(0, steps)).toBeNull();
    expect(progressLabel(3999, steps)).toBeNull();
  });
  it("moves to the latest reached step", () => {
    expect(progressLabel(4000, steps)).toBe("b");
    expect(progressLabel(11999, steps)).toBe("b");
    expect(progressLabel(60000, steps)).toBe("c");
  });
});
