/**
 * Soru kartı içi serbest cevap (karar 0412): çalışan Next sunucusu + gerçek başsız Chrome (CDP).
 * YALNIZCA yerel veritabanı ve sunucu; yanıtlar sahte yorumlayıcıyla önceden yazılır, gönderim yolu
 * gerçek arayüzden geçer (tıklama, klavye, `sendMessageAction`). Bu test gerçek Gemini kabul testinin
 * YERİNE GEÇMEZ; yalnızca kartın arayüz ve gönderim davranışını sınar.
 * Sunucu `CHAT_DISCOVERY_ENABLED=true CHAT_UX_V2=true PRODUCT_ACCESS=open` ve sahte `GEMINI_API_KEY`
 * ile açılmalıdır.
 *
 *   E2E_BASE_URL=http://localhost:3352 DATABASE_URL_OWNER=<yerel> SESSION_SECRET=<aynı> \
 *     E2E_SHOTS=<klasör> pnpm --filter @arilla/web test:e2e chat-inline-custom-answer
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type ChatInterpreter,
  createConversation,
  generateRawToken,
  hashToken,
  processPendingTurn,
} from "@arilla/core";
import { rejectAll, serializeConsent } from "@arilla/core/cookie-consent";
import { createDatabase } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, type CdpPage, findChrome } from "./cdp.ts";

function requireLocal(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} tanımlı değil`);
  const host = new URL(value).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
    throw new Error(`${name} yerel değil (${host}); E2E yalnızca yerelde çalışır.`);
  }
  return value;
}

const BASE = requireLocal("E2E_BASE_URL").replace(/\/+$/, "");
const CHROME = findChrome();
const TAG = `card${Date.now().toString(36)}`;
const db = createDatabase(requireLocal("DATABASE_URL_OWNER"));
const client = db.$client;
const usage = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const SHOTS = process.env.E2E_SHOTS;

let userId = 0;
let browser: Browser | undefined;
let page: CdpPage;

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await client.query(sql, params)).rows as T[];
}

const clarifying = (questionId: string): ChatInterpreter => ({
  modelVersion: "e2e-fake",
  async interpret() {
    return {
      value: {
        action: "clarify",
        message: "Hangi tür?",
        question: {
          id: questionId,
          title: "Ne tür bir lamba arıyorsun?",
          options: [
            { label: "Masa lambası", description: null, value: "masa" },
            { label: "Ayaklı lamba", description: null, value: "ayakli" },
          ],
          allowCustomAnswer: true,
          skippable: true,
        },
        intent: null,
      },
      usage,
      modelVersion: "e2e-fake",
    };
  },
});

/** Bekleyen sorusu olan, gerçek yolla açılabilir sohbet. */
async function clarifyConversation(questionId: string): Promise<string> {
  const created = await createConversation(db, { userId, message: `${TAG} lamba` });
  if (created.status !== "created") throw new Error(created.status);
  const turn = await processPendingTurn(db, {
    userId,
    conversationId: created.conversationId,
    interpreter: clarifying(questionId),
  });
  if (turn.status !== "answered") throw new Error(`tur: ${turn.status}`);
  return created.conversationId;
}

async function userMessages(id: string) {
  return q<{ seq: number; kind: string; content: string; payload: Record<string, unknown> | null }>(
    "SELECT seq, kind, content, payload FROM chat_message WHERE conversation_id = $1 AND role = 'user' ORDER BY seq",
    [id],
  );
}

async function open(id: string): Promise<void> {
  await page.goto(`${BASE}/?s=${id}`);
  await page.evaluate(
    `new Promise((resolve) => { const t = setInterval(() => { if (document.querySelector('[data-question-dock]')) { clearInterval(t); resolve(true); } }, 100); setTimeout(() => resolve(false), 15000); })`,
  );
  if (process.env.E2E_DEBUG) {
    console.log(
      await page.evaluate<string>("location.href + ' | ' + document.body.innerText.slice(0, 600)"),
    );
    await shot("debug-open");
  }
}

const CUSTOM_INPUT = "[data-custom-answer] input";

/** "Başka bir şey…" düğmesini (stil adları derlemede değişir) metniyle bulup gerçek tıklamayla açar. */
async function openCustom(): Promise<void> {
  await page.evaluate(
    `(() => { const b = [...document.querySelectorAll('[data-question-dock] button')].find((x) => x.textContent?.includes('Başka bir şey')); b?.setAttribute('data-test-other', ''); return !!b; })()`,
  );
  await page.click("[data-test-other]");
  await wait(300);
}

async function shot(name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}

const activeIsCustom = () =>
  page.evaluate<boolean>(
    `document.activeElement === document.querySelector(${JSON.stringify(CUSTOM_INPUT)})`,
  );
const customValue = () =>
  page.evaluate<string>(`document.querySelector(${JSON.stringify(CUSTOM_INPUT)})?.value ?? ''`);
const composerValue = () =>
  page.evaluate<string>("document.querySelector('textarea')?.value ?? ''");
const sendDisabled = () =>
  page.evaluate<boolean>(
    `document.querySelector('[data-custom-answer] button[type=submit]')?.disabled ?? true`,
  );

beforeAll(async () => {
  if (!CHROME) return;
  const user = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1, 'user') RETURNING id",
    [`${TAG}@test.local`],
  );
  userId = Number(user[0]?.id);
  const token = generateRawToken();
  await q(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '2 hours')",
    [userId, hashToken(token)],
  );
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "session", token);
  await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
});

afterAll(async () => {
  await browser?.close();
  if (userId) {
    await q("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await q("DELETE FROM app_user WHERE id = $1", [userId]);
  }
  await client.end();
});

describe.skipIf(!CHROME)("in-card custom answer (decision 0412)", () => {
  for (const viewport of [
    { name: "desktop", width: 1280, height: 800, touch: false },
    { name: "mobile", width: 390, height: 780, touch: true },
  ]) {
    describe(viewport.name, () => {
      it("opens focused inside the card, keeps drafts independent, ignores digits and empty sends", async () => {
        await page.setViewport(viewport);
        await page.setColorScheme("light");
        const id = await clarifyConversation(`lamp_${viewport.name}_a`);
        await open(id);
        await shot(`${viewport.name}-1-card`);

        // Alt kutuda önceden yazılmış taslak, kart alanı açılınca silinmemeli.
        await page.evaluate("document.querySelector('textarea')?.focus(); true");
        await page.typeText("alt taslak");
        expect(await composerValue()).toBe("alt taslak");

        // Yazının yanındaki boş alan da düğmenin parçası: düğme Atla'ya kadar uzanır.
        const reach = await page.evaluate<number>(
          `(() => { const all = [...document.querySelectorAll('[data-question-dock] button')]; const o = all.find((x) => x.textContent?.includes('Başka bir şey')); const k = all.find((x) => x.textContent?.trim() === 'Atla'); return k.getBoundingClientRect().left - o.getBoundingClientRect().right; })()`,
        );
        expect(reach).toBeLessThanOrEqual(16);
        await openCustom();
        expect(await activeIsCustom()).toBe(true);
        expect(await sendDisabled()).toBe(true);

        // Rakam tuşu seçenek seçmemeli; metne yazılmalı.
        await page.typeText("ince 2 mm ş ğ İ");
        expect(await customValue()).toBe("ince 2 mm ş ğ İ");
        expect(await composerValue()).toBe("alt taslak");
        expect(await sendDisabled()).toBe(false);
        expect((await userMessages(id)).length).toBe(1); // yalnızca ilk mesaj

        // Giriş alanı görünür alanda ve alt kutunun altında kalmıyor.
        const box = await page.evaluate<{ top: number; bottom: number; inner: number }>(
          `(() => { const r = document.querySelector(${JSON.stringify(CUSTOM_INPUT)}).getBoundingClientRect(); const c = document.querySelector('textarea').getBoundingClientRect(); return { top: r.top, bottom: Math.min(r.bottom, c.top), inner: innerHeight }; })()`,
        );
        expect(box.top).toBeGreaterThanOrEqual(0);
        expect(box.bottom).toBeLessThanOrEqual(box.inner);
        await shot(`${viewport.name}-2-open-light`);
        // Koyu tema: aynı açık kart, aynı belirteçler.
        await page.setColorScheme("dark");
        await wait(300);
        await shot(`${viewport.name}-3-open-dark`);
        await page.setColorScheme("light");
      });

      it("Enter sends once, carries the question id server-side and never twice", async () => {
        await page.setViewport(viewport);
        const questionId = `lamp_${viewport.name}_b`;
        const id = await clarifyConversation(questionId);
        await open(id);
        await openCustom();
        // Boş ya da yalnız boşluk: gönderilmez.
        await page.press("Enter");
        await page.typeText("   ");
        await page.press("Enter");
        await wait(500);
        expect((await userMessages(id)).length).toBe(1);

        await page.typeText("ince ve hafif");
        // Çift Enter: tek mesaj.
        await page.press("Enter");
        await page.press("Enter");
        await wait(2500);
        const messages = await userMessages(id);
        expect(messages.map((m) => m.content)).toEqual([`${TAG} lamba`, "ince ve hafif"]);
        expect(messages[1]).toMatchObject({
          kind: "text",
          payload: { answersQuestion: questionId },
        });
      });

      it("the send icon sends the same way", async () => {
        await page.setViewport(viewport);
        const questionId = `lamp_${viewport.name}_c`;
        const id = await clarifyConversation(questionId);
        await open(id);
        await openCustom();
        await page.typeText("dekoratif");
        await page.click("[data-custom-answer] button[type=submit]");
        await wait(2500);
        const messages = await userMessages(id);
        expect(messages.at(-1)).toMatchObject({
          content: "dekoratif",
          payload: { answersQuestion: questionId },
        });
        expect(messages).toHaveLength(2);
      });

      it("presets and skip still work while a custom draft is open", async () => {
        await page.setViewport(viewport);
        const preset = await clarifyConversation(`lamp_${viewport.name}_d`);
        await open(preset);
        await openCustom();
        await page.typeText("vazgeçtim");
        await page.evaluate(
          `(() => { const b = [...document.querySelectorAll('[data-question-dock] button')].find((x) => x.textContent?.includes('Masa lambası')); b?.setAttribute('data-test-preset', ''); return !!b; })()`,
        );
        await page.click("[data-test-preset]");
        await wait(2500);
        const presetMessages = await userMessages(preset);
        expect(presetMessages.at(-1)).toMatchObject({ kind: "option", content: "Masa lambası" });
        expect(presetMessages).toHaveLength(2);

        const skipped = await clarifyConversation(`lamp_${viewport.name}_e`);
        await open(skipped);
        await openCustom();
        await page.typeText("vazgeçtim");
        await page.evaluate(
          `(() => { const b = [...document.querySelectorAll('[data-question-dock] button')].find((x) => x.textContent?.trim() === 'Atla'); b?.setAttribute('data-test-skip', ''); return !!b; })()`,
        );
        await page.click("[data-test-skip]");
        await wait(2500);
        const skipMessages = await userMessages(skipped);
        expect(skipMessages.at(-1)).toMatchObject({ kind: "skip" });
        expect(skipMessages).toHaveLength(2);
      });

      it("a stale card cannot attach its text to a newer question", async () => {
        await page.setViewport(viewport);
        const id = await clarifyConversation(`lamp_${viewport.name}_f`);
        await open(id);
        await openCustom();
        await page.typeText("eski kart");
        // Başka bir sekme soruyu atladı ve yeni soru geldi.
        await q(
          "UPDATE conversation SET pending_question = jsonb_set(pending_question, '{id}', to_jsonb($2::text)) WHERE id = $1",
          [id, `lamp_${viewport.name}_yeni`],
        );
        await page.press("Enter");
        await wait(2500);
        const messages = await userMessages(id);
        expect(messages).toHaveLength(1); // yeni soruya bağlı mesaj yazılmadı
        // Metin kaybolmadı: kart yenilenince alt kutuya taşındı ya da kartta kaldı.
        const kept = await page.evaluate<boolean>(
          "[...document.querySelectorAll('input, textarea')].some((e) => e.value === 'eski kart')",
        );
        expect(kept).toBe(true);
      });
    });
  }
});
