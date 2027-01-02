import { buildEmailPreviews } from "@arilla/core";
import { describe, expect, it } from "vitest";
import { AUTOMATIONS } from "./automations.ts";

describe("otomasyon listesi", () => {
  it("her şablon tam bir otomasyona bağlıdır", () => {
    const listed = AUTOMATIONS.flatMap((item) => item.templates).sort();
    const templates = buildEmailPreviews()
      .map((item) => item.key)
      .sort();
    expect(listed).toEqual(templates);
  });
});
