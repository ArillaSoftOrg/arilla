import { describe, expect, it } from "vitest";
import { ADMIN_NAV, adminNavItems } from "./admin-nav.ts";

describe("yönetim menüsü (Y4-B1)", () => {
  it("on grup ve 27 satır", () => {
    expect(ADMIN_NAV.map((group) => [group.label, group.items.length])).toEqual([
      ["Genel bakış", 1],
      ["Kullanıcı yönetimi", 4],
      ["Analitik", 5],
      ["Katalog", 4],
      ["Veri toplama", 2],
      ["Yapay zekâ", 3],
      ["Arama kalitesi", 2],
      ["İçerik", 2],
      ["Sistem sağlığı", 3],
      ["Güvenlik", 1],
    ]);
  });

  it("e-posta tek satırdır ve kampanyaları kapsar", () => {
    const rows = ADMIN_NAV.flatMap((group) => group.items);
    const email = rows.filter((row) => row.label === "E-posta");
    expect(email).toHaveLength(1);
    expect(email[0]?.ownTabs).toBe(true);
    expect(email[0]?.tabs.map((tab) => [tab.href, tab.capability])).toEqual([
      ["/yonetim/eposta", "email.manage"],
      ["/yonetim/kampanyalar", "marketing.manage"],
    ]);
  });

  it("lig aktif menüde değil; her adres bir kez geçer", () => {
    const hrefs = adminNavItems().map((item) => item.href);
    expect(hrefs).not.toContain("/yonetim/lig");
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});
