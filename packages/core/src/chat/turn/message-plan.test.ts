import { describe, expect, it } from "vitest";
import { planAssistantMessage } from "./message-plan.ts";

const search = { seq: 2, role: "assistant", kind: "search" };
const run = (status: string, texts: string[] = [], failure: string | null = null) => ({
  status,
  texts,
  failure,
});
const plan = (r: ReturnType<typeof run> | undefined, message = search) =>
  planAssistantMessage({ message, lastSeq: 2, searching: true, run: r });

describe("planAssistantMessage (decision 0390)", () => {
  it("shows the catalog search when there is no research", () => {
    expect(plan(undefined)).toMatchObject({
      searchBlock: true,
      replacedIntro: null,
      linkVisible: true,
    });
  });

  it("hides the search block and link cards while research runs", () => {
    expect(plan(run("running"))).toMatchObject({ searchBlock: false, linkVisible: false });
  });

  it("says research was unfinished only when it really started", () => {
    expect(plan(run("failed", [], "provider")).replacedIntro).toBe("started");
    expect(plan(run("failed", [], "budget")).replacedIntro).toBe("budget");
    expect(plan(run("failed", [], "expired")).replacedIntro).toBeNull();
  });

  it("keeps published research text instead of the catalog fallback", () => {
    expect(plan(run("failed", ["Bölüm"]))).toMatchObject({
      searchBlock: false,
      linkResearched: true,
    });
  });

  it("holds results while a soft question is pending", () => {
    expect(plan(undefined, { ...search, question: {} } as typeof search)).toMatchObject({
      softPending: true,
      searchBlock: false,
    });
  });
});
