/**
 * `/hesap/veri-indir` erişim kuralı, gerçek yerel Postgres: kimlik yalnız oturum çerezinden
 * gelir; her kullanıcı yalnız kendi verisini indirir, misafir hiçbir veri alamaz.
 */
import { generateRawToken, hashToken } from "@arilla/core";
import { createDatabase } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ token: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "session" && state.token ? { name, value: state.token } : undefined,
  }),
  headers: async () => new Headers(),
}));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

function ownerUrl(): string {
  const url = process.env.DATABASE_URL_OWNER;
  if (!url) throw new Error("DATABASE_URL_OWNER tanımlı değil");
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
    throw new Error(`Yerel olmayan veritabanı (${host}).`);
  }
  return url;
}

const owner = createDatabase(ownerUrl()).$client;
const suffix = Date.now();
const users = {
  a: { id: 0, email: `indir-a-${suffix}@test.local`, token: generateRawToken() },
  b: { id: 0, email: `indir-b-${suffix}@test.local`, token: generateRawToken() },
};

beforeAll(async () => {
  for (const user of Object.values(users)) {
    const res = await owner.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
      user.email,
    ]);
    user.id = Number(res.rows[0].id);
    await owner.query(
      "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
      [user.id, hashToken(user.token)],
    );
  }
});

afterAll(async () => {
  await owner.query("DELETE FROM app_user WHERE id = ANY($1)", [[users.a.id, users.b.id]]);
  await owner.end();
});

describe("/hesap/veri-indir", () => {
  it("her oturum yalnız kendi verisini indirir", async () => {
    const { GET } = await import("./route.ts");
    for (const [self, other] of [
      [users.a, users.b],
      [users.b, users.a],
    ] as const) {
      state.token = self.token;
      const response = await GET();
      const body = await response.text();
      expect(response.headers.get("content-disposition")).toContain("attachment");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(body).toContain(self.email);
      expect(body).not.toContain(other.email);
    }
  });

  it("oturumsuz ve geçersiz oturumlu istek veri alamaz", async () => {
    const { GET } = await import("./route.ts");
    for (const token of [undefined, generateRawToken()]) {
      state.token = token;
      await expect(GET()).rejects.toThrow("redirect:/giris");
    }
  });
});
