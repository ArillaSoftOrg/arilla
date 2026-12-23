import { describe, expect, it } from "vitest";
import {
  appendTimelineEvent,
  buildResearchTimeline,
  DEFAULT_RULES,
  isChatResearchTimelineEnabled,
  type TimelineEventInput,
  type TimelineRule,
} from "./research-timeline.ts";

const ev = (
  seq: number,
  kind: string,
  payload: Record<string, unknown> = {},
): TimelineEventInput => ({ seq, kind, payload });
const keys = (events: TimelineEventInput[]) =>
  buildResearchTimeline(events).steps.map((s) => `${s.key}:${s.state}`);

// Gerçek sıra (service.ts): interpreted -> searching -> results{count} -> done{outcome}
const REAL = [
  ev(1, "stage", { stage: "interpreted" }),
  ev(2, "stage", { stage: "searching" }),
  ev(3, "results", { count: 24 }),
  ev(4, "done", { outcome: "ok" }),
];

describe("araştırma zaman çizelgesi: gerçek olay sıralaması", () => {
  it("olay yok: aşama yok (yapay adım üretilmez)", () => {
    const t = buildResearchTimeline([]);
    expect(t.steps).toEqual([]);
    expect(t.status).toBe("waiting");
  });
  it("her olay geldikçe yalnız gerçekleşen aşamalar; en ileri aşama aktif", () => {
    expect(keys(REAL.slice(0, 1))).toEqual(["understood:active"]);
    expect(keys(REAL.slice(0, 2))).toEqual(["understood:done", "searching:active"]);
    expect(keys(REAL.slice(0, 3))).toEqual(["understood:done", "searching:done", "results:active"]);
    const full = buildResearchTimeline(REAL);
    expect(full.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
      "understood:done",
      "searching:done",
      "results:done",
      "completed:done",
    ]);
    expect(full.status).toBe("completed");
  });
  it("sayı anlamı: yalnız `results` olayının bildirdiği listelenen sayı; başka sayı türetilmez", () => {
    const t = buildResearchTimeline(REAL);
    expect(t.resultCount).toBe(24);
    expect(t.steps.find((s) => s.key === "searching")?.count).toBeUndefined();
    expect(buildResearchTimeline(REAL.slice(0, 2)).resultCount).toBeNull();
  });
  it("sıra dışı gelen olaylar kanonik sıraya oturur", () => {
    expect(
      keys([
        REAL[2] as TimelineEventInput,
        REAL[0] as TimelineEventInput,
        REAL[1] as TimelineEventInput,
      ]),
    ).toEqual(["understood:done", "searching:done", "results:active"]);
  });
  it("tekrarlanan olay ve aynı seq yeniden oynatması tek sayılır (SSE yeniden bağlanma)", () => {
    const replay = [...REAL, ...REAL, ev(2, "stage", { stage: "searching" })];
    expect(buildResearchTimeline(replay)).toEqual(buildResearchTimeline(REAL));
  });
  it("aynı aşama yeni seq ile tekrar gelirse tek adım; son sayı geçerli", () => {
    const t = buildResearchTimeline([...REAL.slice(0, 3), ev(5, "results", { count: 8 })]);
    expect(t.steps.filter((s) => s.key === "results")).toHaveLength(1);
    expect(t.resultCount).toBe(8);
  });
  it("araştırma erken tamamlanır (arama olayı olmadan done): yalnız gerçekleşenler + tamamlandı", () => {
    const t = buildResearchTimeline([
      ev(1, "stage", { stage: "interpreted" }),
      ev(2, "done", { outcome: "answered", route: "product_question" }),
    ]);
    expect(t.steps.map((s) => s.key)).toEqual(["understood", "completed"]);
    expect(t.status).toBe("completed");
  });
  it("sadece done (yapılandırılmış eylem): tek 'completed' adımı", () => {
    expect(
      buildResearchTimeline([
        ev(1, "done", { route: "structured_action", action: "sort" }),
      ]).steps.map((s) => s.key),
    ).toEqual(["completed"]);
  });
  it("boş sonuç: results.count=0 ve no_results sonucu; hata değil", () => {
    const t = buildResearchTimeline([
      ...REAL.slice(0, 2),
      ev(3, "results", { count: 0 }),
      ev(4, "done", { outcome: "no_results" }),
    ]);
    expect(t.resultCount).toBe(0);
    expect(t.status).toBe("completed");
    expect(t.steps.at(-1)).toMatchObject({ key: "no_results", state: "done" });
  });
  it("timeout ve hata: son adım failed, durum failed; önceki gerçek adımlar korunur", () => {
    const to = buildResearchTimeline([...REAL.slice(0, 2), ev(3, "done", { outcome: "timeout" })]);
    expect(to.status).toBe("failed");
    expect(to.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
      "understood:done",
      "searching:done",
      "timeout:failed",
    ]);
    expect(buildResearchTimeline([ev(1, "done", { outcome: "failed" })]).steps[0]).toMatchObject({
      key: "failed",
      state: "failed",
    });
  });
  it("results olmadan biten arama dogrulanmamis isaretlenir; results varsa isaretlenmez", () => {
    const t = buildResearchTimeline([...REAL.slice(0, 2), ev(3, "done", { outcome: "ok" })]);
    expect(t.steps.find((s) => s.key === "searching")?.detail).toBe("unconfirmed");
    expect(
      buildResearchTimeline(REAL).steps.find((s) => s.key === "searching")?.detail,
    ).toBeUndefined();
    expect(
      buildResearchTimeline(REAL.slice(0, 2)).steps.find((s) => s.key === "searching")?.detail,
    ).toBeUndefined();
  });
  it("kesinti (cancelled/superseded): interrupted", () => {
    expect(
      buildResearchTimeline([
        ev(1, "stage", { stage: "searching" }),
        ev(2, "done", { outcome: "superseded" }),
      ]).status,
    ).toBe("interrupted");
  });
  it("soru sorma (clarify) ve kısmi hata ayrı aşama; kısmi hata sonrası tur tamamlanabilir", () => {
    const t = buildResearchTimeline([
      ev(1, "stage", { stage: "interpreted" }),
      ev(2, "clarify"),
      ev(3, "done", { outcome: "clarify" }),
    ]);
    expect(t.steps.map((s) => s.key)).toEqual(["understood", "clarify", "completed"]);
    const p = buildResearchTimeline([
      ...REAL.slice(0, 3),
      ev(4, "partial_error", { stage: "web" }),
      ev(5, "done", { outcome: "partial" }),
    ]);
    expect(p.steps.find((s) => s.key === "partial_error")).toMatchObject({
      state: "failed",
      detail: "web",
    });
    expect(p.status).toBe("completed");
  });
  it("bilinmeyen olay türü ve geçersiz yük yok sayılır; negatif/ondalık sayı kabul edilmez", () => {
    expect(
      buildResearchTimeline([
        ev(1, "mystery"),
        ev(2, "results", { count: -3 }),
        ev(3, "results", { count: 1.5 }),
        ev(4, "results", { count: "9" }),
      ]).steps,
    ).toEqual([]);
  });
  it("genişletilebilir: gelecekteki olaylar kural eklenerek bağlanır (varsayılan kurallar etkinleştirmez)", () => {
    const extra: TimelineRule = {
      seed: (e) => (e.kind === "plan_step" ? { key: "plan_step", rank: 25 } : null),
    };
    // Varsayılan kurallar bilinmeyen olayı göstermez:
    expect(buildResearchTimeline([ev(1, "plan_step")]).steps).toEqual([]);
    // Kural verilirse aşama araya kanonik sıraya göre girer:
    const t = buildResearchTimeline([...REAL.slice(0, 3), ev(9, "plan_step")], {
      rules: [...DEFAULT_RULES, extra],
    });
    expect(t.steps.map((s) => s.key)).toEqual(["understood", "searching", "plan_step", "results"]);
  });
  it("istemci birikimi: appendTimelineEvent yinelenen seq'i eklemez", () => {
    let list: TimelineEventInput[] = [];
    for (const e of [...REAL, ...REAL]) list = appendTimelineEvent(list, e);
    expect(list).toHaveLength(4);
  });
  it("bayrak varsayılan kapalı; yalnız tam 'on'", () => {
    expect(isChatResearchTimelineEnabled({})).toBe(false);
    expect(isChatResearchTimelineEnabled({ CHAT_RESEARCH_TIMELINE: "true" })).toBe(false);
    expect(isChatResearchTimelineEnabled({ CHAT_RESEARCH_TIMELINE: "on" })).toBe(true);
  });
});
