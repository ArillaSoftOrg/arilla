/**
 * Misafir araması (model çağrısı yok) ve girişten sonra devri (karar 0343). `guest-search.ts`
 * ve `guest-handoff.ts` ile aynı adımlar ve aynı kayıt.
 */
import {
  allowMobileRequest,
  createConversation,
  decodeInputs,
  emptyIntent,
  encodeInput,
  isChatDiscoveryEnabled,
  type MobileGuestResult,
  type SessionUser,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { clientIp } from "../../../../lib/client-ip.ts";
import {
  GUEST_FOUND_TEXT,
  guestAnswerRows,
  guestEmptyText,
  resolveGuestSearch,
  searchGuestItems,
} from "../../../../sohbet/guest-search.ts";
import { guestRequestKey } from "./chat.ts";
import { fail, json, readJson } from "./http.ts";
import { mobileProducts } from "./products.ts";

async function parse(request: Request) {
  const body = await readJson(request);
  const query = typeof body?.query === "string" ? body.query.trim().slice(0, 500) : "";
  const raw = Array.isArray(body?.steps)
    ? body.steps.filter((s): s is string => typeof s === "string").slice(0, 12)
    : [];
  return query ? { query, steps: decodeInputs(raw) } : null;
}

export async function guestSearch(request: Request): Promise<Response> {
  if (!(await allowMobileRequest("guest_search", clientIp(request.headers), 60))) {
    return fail(429, "rate_limited");
  }
  const input = await parse(request);
  if (!input) return fail(400, "invalid_input");
  const db = getDatabase();
  const { decision, parsed, refusal } = await resolveGuestSearch(db, input.query, input.steps);
  const question = !refusal && decision.action === "clarify" ? decision.question : null;
  const items = parsed ? await searchGuestItems(db, parsed) : [];
  const result: MobileGuestResult = {
    question: question
      ? {
          id: question.id,
          title: question.text,
          // `value` bir sonraki isteğe eklenecek hazır adımdır; istemci kodlama bilmez.
          options: question.options.map((o) => ({
            label: o.label,
            value: encodeInput({ type: "answer", questionId: question.id, optionId: o.id }),
          })),
          multi: false,
          allowCustomAnswer: true,
          skippable: true,
        }
      : null,
    answers: guestAnswerRows(input.steps).map((a) => a.text),
    text: question ? null : (refusal ?? (items.length > 0 ? GUEST_FOUND_TEXT : guestEmptyText())),
    products: mobileProducts(items),
    steps: input.steps.map(encodeInput),
    skipStep: question ? encodeInput({ type: "skip", questionId: question.id }) : null,
  };
  return json(result);
}

export async function guestContinue(request: Request, user: SessionUser): Promise<Response> {
  if (!isChatDiscoveryEnabled()) return fail(409, "unavailable");
  const input = await parse(request);
  if (!input) return fail(400, "invalid_input");
  const db = getDatabase();
  const { parsed } = await resolveGuestSearch(db, input.query, input.steps);
  const hasResults = parsed !== null && (await searchGuestItems(db, parsed)).length > 0;
  // Sonuç görmediyse istemci tam mesajı normal sohbet turuna gönderir (yapay zekâ izni orada).
  const answers = guestAnswerRows(input.steps.filter((step) => step.type !== "skip"));
  const message = [input.query, ...answers.map((a) => a.text)].join(", ").slice(0, 500);
  if (!hasResults || !parsed) return json({ id: null, message });
  const steps = input.steps.map(encodeInput);
  const priceMin = parsed.filters.price_min;
  const priceMax = parsed.filters.price_max;
  const created = await createConversation(db, {
    userId: user.id,
    message,
    requestKey: guestRequestKey(user.id, input.query, steps),
    guestReply: {
      content: GUEST_FOUND_TEXT,
      search: { query: input.query, steps },
      intent: {
        ...emptyIntent(parsed.unparsed || input.query),
        priceMin: typeof priceMin === "number" ? priceMin / 100 : null,
        priceMax: typeof priceMax === "number" ? priceMax / 100 : null,
      },
    },
  });
  if (created.status !== "created") return fail(409, created.status);
  return json({ id: created.conversationId, message }, 201);
}
